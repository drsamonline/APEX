import * as THREE from 'three'
import { Ocean } from './ocean/spectrum'

/**
 * Sea level, driven by a real wave spectrum.
 *
 * A Phillips spectrum is evolved in time and inverted by a 2D FFT into a height
 * field; the plane's vertices are displaced from that field every update, with
 * normals from the neighbouring heights. It is the Tessendorf method at 64²
 * rather than 512², because the transform runs on the CPU and has to fit a frame
 * budget — but it is a spectrum, not a sum of sines.
 *
 * The field updates at 20 Hz and the plane follows the player, so the cost is
 * amortised and the waves stay anchored to world coordinates. The tile is wider
 * than the view distance, or the sea ends in mid-air at the horizon.
 */

export const SEA_LEVEL = 0.15

export interface WaterOptions {
  /** Spectrum resolution. Power of two. */
  size?: number
  /** Metres covered by one tile of the spectrum. */
  tile?: number
  amplitude?: number
  /** Height-field updates per second. */
  updateHz?: number
  /**
   * If an update costs more than this, the update rate halves — down to
   * `minHz`. The sea keeps moving; it just moves at a lower rate instead of
   * taking the frame with it.
   */
  budgetMs?: number
  minHz?: number
}

export interface Water {
  mesh: THREE.Mesh
  update(dt: number, player: { x: number; z: number }): void
  /** Height of the water surface at a world position. */
  heightAt(x: number, z: number): number
  stats: { updates: number; lastMs: number; maxMs: number; hz: number }
  dispose(): void
}

export async function createWater(
  nodeBased: boolean,
  options: WaterOptions = {}
): Promise<Water> {
  const size = options.size ?? 64
  const tile = options.tile ?? 1500
  const updateHz = options.updateHz ?? 20

  const ocean = new Ocean({ size, tile, amplitude: options.amplitude ?? 1, windSpeed: 15, windDirection: 0.4 })

  // One quad per spectrum cell, so every vertex lands on a sample.
  const geometry = new THREE.PlaneGeometry(tile, tile, size, size)
  geometry.rotateX(-Math.PI / 2)
  geometry.deleteAttribute('uv')

  let material: THREE.Material
  try {
    if (!nodeBased) throw new Error('node renderer not active')
    material = await buildTslWater()
  } catch (err) {
    console.warn('[apex] TSL water unavailable, using a flat material.', err)
    material = new THREE.MeshStandardMaterial({
      color: 0x0d3346,
      roughness: 0.16,
      metalness: 0.4,
      transparent: true,
      opacity: 0.92
    })
  }

  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = 'water'
  mesh.position.y = SEA_LEVEL
  mesh.frustumCulled = false

  const position = geometry.getAttribute('position') as THREE.BufferAttribute
  const normal = geometry.getAttribute('normal') as THREE.BufferAttribute
  const baseX = new Float32Array(position.count)
  const baseZ = new Float32Array(position.count)
  for (let i = 0; i < position.count; i++) {
    baseX[i] = position.getX(i)
    baseZ[i] = position.getZ(i)
  }

  const stats = { updates: 0, lastMs: 0, maxMs: 0, hz: updateHz }
  const budgetMs = options.budgetMs ?? 3
  const minHz = options.minHz ?? 6
  let clock = 0
  let accumulator = 0
  let currentHz = updateHz

  /**
   * Displace the plane from the height field.
   *
   * The field is read by index, not sampled by position: the plane snaps to
   * eighths of a tile and the spectrum is a power of two, so the offset between
   * them is always a whole number of cells. Bilinear sampling here cost 16 ms a
   * frame; indexing costs two.
   */
  const displace = (): void => {
    const t0 = performance.now()
    const field = ocean.update(clock)
    const heights = field.height
    const n = size + 1
    const cell = tile / size

    const offsetI = Math.round((mesh.position.x / tile) * size) % size
    const offsetJ = Math.round((mesh.position.z / tile) * size) % size
    const wrap = (v: number): number => ((v % size) + size) % size

    const at = (i: number, j: number): number =>
      heights[wrap(j + offsetJ) * size + wrap(i + offsetI)]

    const chop = 0.45

    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const idx = j * n + i
        const h = at(i, j)
        const hx = at(i + 1, j)
        const hz = at(i, j + 1)

        // Choppy displacement sharpens crests and flattens troughs.
        position.setXYZ(idx, baseX[idx] + (hx - h) * chop, h, baseZ[idx] + (hz - h) * chop)

        // Normal from the neighbouring heights, same grid.
        const dx = (hx - at(i - 1, j)) / (2 * cell)
        const dz = (hz - at(i, j - 1)) / (2 * cell)
        const len = Math.hypot(dx, 1, dz) || 1
        normal.setXYZ(idx, -dx / len, 1 / len, -dz / len)
      }
    }

    position.needsUpdate = true
    normal.needsUpdate = true
    stats.updates++
    stats.lastMs = performance.now() - t0
    if (stats.lastMs > stats.maxMs) stats.maxMs = stats.lastMs
  }

  // First displacement before the mesh is ever drawn.
  displace()

  const update = (dt: number, player: { x: number; z: number }): void => {
    clock += dt
    // Snap the plane so it does not crawl, at an eighth of a tile.
    const step = tile / 8
    mesh.position.x = Math.round(player.x / step) * step
    mesh.position.z = Math.round(player.z / step) * step

    accumulator += dt
    if (accumulator >= 1 / currentHz) {
      accumulator = accumulator % (1 / currentHz)
      displace()

      // Adapt the rate, not the quality: a slow machine gets a slower sea
      // rather than a frame that stalls every time the spectrum is inverted.
      if (stats.lastMs > budgetMs && currentHz > minHz) {
        currentHz = Math.max(minHz, currentHz / 2)
        stats.hz = currentHz
      } else if (stats.lastMs < budgetMs * 0.4 && currentHz < updateHz) {
        currentHz = Math.min(updateHz, currentHz * 2)
        stats.hz = currentHz
      }
    }
  }

  return {
    mesh,
    update,
    heightAt: (x, z) => SEA_LEVEL + ocean.sampleHeight(x, z),
    stats,
    dispose: () => {
      geometry.dispose()
      material.dispose()
    }
  }
}

async function buildTslWater(): Promise<THREE.Material> {
  const { MeshStandardNodeMaterial } = await import('three/webgpu')
  const tsl = await import('three/tsl')
  const T = tsl as unknown as Record<string, any>

  const material = new MeshStandardNodeMaterial()
  material.transparent = true
  material.roughness = 0.1
  material.metalness = 0.4

  const y = T.positionWorld.y
  const ny = T.normalWorld.y

  const deep = T.vec3(0.012, 0.055, 0.092)
  const shallow = T.vec3(0.035, 0.15, 0.2)
  const foam = T.vec3(0.62, 0.72, 0.76)

  // Height above sea level picks the colour; a flat normal is 1, a steep face
  // is lower, and the crests are what foam.
  const body = T.mix(deep, shallow, T.smoothstep(-2.4, 1.2, y))
  const crest = T.smoothstep(1.3, 2.4, y)
  // Foam on steep water. Same reason as the terrain: reversed smoothstep edges
  // are undefined, so invert with a subtraction instead.
  const steep = T.float(1).sub(T.smoothstep(0.75, 0.92, ny))

  material.colorNode = T.mix(body, foam, crest.mul(0.5).add(steep.mul(0.25)))
  material.emissiveNode = T.vec3(0.01, 0.04, 0.055).mul(T.smoothstep(0.0, 1.8, y))
  material.roughnessNode = T.mix(T.float(0.04), T.float(0.4), crest)

  return material as unknown as THREE.Material
}

import * as THREE from 'three'
import type { TerrainSource } from './terrain-source'
import { Rng } from './rng'

/**
 * Vegetation and rock scatter — the last open item from Batch 2.
 *
 * Plain `THREE.InstancedMesh`, not `InstancedMesh2`.
 *
 * `@three.ez/instanced-mesh` was the plan, and it does exactly what the Blueprint
 * asks for — per-instance frustum culling and LOD. But it patches WebGL materials
 * by rewriting their shader source in `onBeforeRender`, and this renderer is the
 * WebGPU node renderer (forced onto WebGL2). The patch throws on every instance
 * and takes the whole frame with it: `Cannot read properties of undefined
 * (reading 'get')` inside `patchMaterial`. See DECISIONS D13.
 *
 * What is lost is per-instance culling. What is kept is the point of the exercise:
 * 1 300 props in two draw calls, placed deterministically on terrain that the
 * physics worker collides against.
 *
 * Placement is rejection-sampled from the same terrain the renderer draws and
 * the physics worker collides against, so a tree is never in the air and never
 * in the sea. The set is rebuilt when the player travels far enough that the
 * ring around them has moved.
 */

export interface ScatterOptions {
  seed: number
  /** Radius around the player that is populated. */
  radius: number
  trees: number
  rocks: number
  /** Rebuild once the player has moved this far from the last build. */
  rebuildDistance: number
}

export const DEFAULT_SCATTER: ScatterOptions = {
  seed: 0xa9e7,
  radius: 210,
  trees: 900,
  rocks: 500,
  rebuildDistance: 120
}

export interface ScatterStats {
  trees: number
  rocks: number
  builds: number
  buildMs: number
}

export class Scatter {
  readonly group = new THREE.Group()
  readonly stats: ScatterStats = { trees: 0, rocks: 0, builds: 0, buildMs: 0 }

  private source: TerrainSource
  private options: ScatterOptions
  private trees: THREE.InstancedMesh | null = null
  private rocks: THREE.InstancedMesh | null = null
  private lastBuild = { x: Number.NaN, z: Number.NaN }

  constructor(source: TerrainSource, options: Partial<ScatterOptions> = {}) {
    this.source = source
    this.options = { ...DEFAULT_SCATTER, ...options }
    this.group.name = 'scatter'
    this.build(0, 0)
  }

  /** Rebuild if the player has moved far enough. Cheap to call every frame. */
  update(x: number, z: number): void {
    if (Number.isNaN(this.lastBuild.x)) return this.build(x, z)
    const moved = Math.hypot(x - this.lastBuild.x, z - this.lastBuild.z)
    if (moved > this.options.rebuildDistance) this.build(x, z)
  }

  dispose(): void {
    for (const mesh of [this.trees, this.rocks]) {
      if (!mesh) continue
      this.group.remove(mesh)
      mesh.geometry.dispose()
    }
    this.trees = null
    this.rocks = null
  }

  private build(centreX: number, centreZ: number): void {
    const t0 = performance.now()
    this.lastBuild = { x: centreX, z: centreZ }
    this.dispose()

    const { seed, radius } = this.options
    const rng = new Rng(seed ^ 0x5ca7)

    // One RNG stream per category, so adding rocks does not reshuffle the trees.
    const trees: Array<{ x: number; z: number; y: number; scale: number; yaw: number }> = []
    const rocks: Array<{ x: number; z: number; y: number; scale: number; yaw: number }> = []

    const sample = (count: number, out: typeof trees, minHeight: number, maxSlope: number): void => {
      let guard = 0
      while (out.length < count && guard < count * 24) {
        guard++
        const a = rng.range(0, Math.PI * 2)
        const r = Math.sqrt(rng.range(0.02, 1)) * radius
        const x = centreX + Math.cos(a) * r
        const z = centreZ + Math.sin(a) * r
        const y = this.source.height(seed, x, z)
        if (y < minHeight) continue

        // Slope from finite differences: trees do not grow on cliffs.
        const d = 3
        const hx = this.source.height(seed, x + d, z) - this.source.height(seed, x - d, z)
        const hz = this.source.height(seed, x, z + d) - this.source.height(seed, x, z - d)
        const slope = Math.hypot(hx, hz) / (2 * d)
        if (slope > maxSlope) continue

        out.push({ x, z, y, scale: rng.range(0.7, 1.5), yaw: rng.range(0, Math.PI * 2) })
      }
    }

    sample(this.options.trees, trees, 3, 0.55)
    sample(this.options.rocks, rocks, 0.5, 0.9)

    this.trees = this.makeMesh(trees, treeGeometry(), 0x2f5d38)
    this.rocks = this.makeMesh(rocks, rockGeometry(), 0x6b6a66)
    this.group.add(this.trees, this.rocks)

    this.stats.trees = trees.length
    this.stats.rocks = rocks.length
    this.stats.builds++
    this.stats.buildMs = performance.now() - t0
  }

  private makeMesh(
    instances: Array<{ x: number; z: number; y: number; scale: number; yaw: number }>,
    geometry: THREE.BufferGeometry,
    colour: number
  ): THREE.InstancedMesh {
    // White base so the per-instance tint is the colour, not a multiplier on it.
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.02 })
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, instances.length))
    mesh.name = `scatter:${colour.toString(16)}`

    const matrix = new THREE.Matrix4()
    const quaternion = new THREE.Quaternion()
    const euler = new THREE.Euler()
    const position = new THREE.Vector3()
    const scale = new THREE.Vector3()

    for (let i = 0; i < instances.length; i++) {
      const item = instances[i]
      euler.set(0, item.yaw, 0, 'YXZ')
      quaternion.setFromEuler(euler)
      position.set(item.x, item.y, item.z)
      scale.setScalar(item.scale)
      matrix.compose(position, quaternion, scale)
      mesh.setMatrixAt(i, matrix)
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.count = instances.length
    mesh.castShadow = true
    mesh.receiveShadow = true

    // Per-instance tint. One flat green for 400 trees is what makes a forest
    // read as a texture rather than as trees.
    const tint = new THREE.Color()
    for (let i = 0; i < instances.length; i++) {
      const shade = 0.78 + ((i * 2654435761) % 1000) / 1000 * 0.42
      tint.setHex(colour).multiplyScalar(shade)
      mesh.setColorAt(i, tint)
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    return mesh
  }
}

/** A conifer: trunk plus two stacked cones, merged into one geometry. */
function treeGeometry(): THREE.BufferGeometry {
  const parts = [
    new THREE.CylinderGeometry(0.12, 0.18, 1.6, 5).translate(0, 0.8, 0),
    new THREE.ConeGeometry(1.15, 2.6, 7).translate(0, 2.4, 0),
    new THREE.ConeGeometry(0.85, 2.0, 7).translate(0, 3.6, 0)
  ]
  return merge(parts)
}

function rockGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.55, 0)
  geo.scale(1, 0.7, 1.1)
  return geo
}

/** Minimal merge: position + normal + index, which is all these parts have. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const indices: number[] = []
  let offset = 0
  for (const part of parts) {
    const pos = part.getAttribute('position')
    const nor = part.getAttribute('normal')
    const idx = part.getIndex()
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i))
      normals.push(nor.getX(i), nor.getY(i), nor.getZ(i))
    }
    if (idx) for (let i = 0; i < idx.count; i++) indices.push(idx.getX(i) + offset)
    offset += pos.count
    part.dispose()
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setIndex(indices)
  geometry.computeBoundingSphere()
  return geometry
}

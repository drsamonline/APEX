import * as THREE from 'three'

/**
 * Sea level — a displaced wave field, not a moving texture.
 *
 * Four crossing wave trains displace the surface in the vertex shader, and the
 * normal is the analytic derivative of the same four, so lighting follows the
 * shape instead of a painted pattern. Crests take foam; the horizon fades into
 * the fog colour so the plane's edge never reads as an edge.
 *
 * The mesh follows the player and the waves do not: wave phase is computed from
 * world coordinates (`uOrigin` + local position), so the surface stays anchored
 * while the plane slides underneath it.
 */

export const SEA_LEVEL = 0.15

export interface WaterOptions {
  size?: number
  segments?: number
  /** Multiplier on wave height. 0 flattens the sea. */
  amplitude?: number
}

export interface Water {
  mesh: THREE.Mesh
  update(dt: number, player: { x: number; z: number }): void
  dispose(): void
}

/** The four trains, in one place so the vertex shader and the normal agree. */
const WAVES = [
  { dirX: 0.06, dirZ: 0.02, freq: 1.15, amp: 0.85, speed: 1.05 },
  { dirX: -0.03, dirZ: 0.09, freq: 0.95, amp: 0.6, speed: 0.85 },
  { dirX: 0.045, dirZ: 0.045, freq: 0.72, amp: 1.05, speed: 0.62 },
  { dirX: -0.11, dirZ: 0.07, freq: 1.4, amp: 0.32, speed: 1.35 }
]

export async function createWater(
  nodeBased: boolean,
  options: WaterOptions = {}
): Promise<Water> {
  const size = options.size ?? 2400
  const segments = options.segments ?? 160
  const amplitude = options.amplitude ?? 1

  const geometry = new THREE.PlaneGeometry(size, size, segments, segments)
  geometry.rotateX(-Math.PI / 2)

  let material: THREE.Material
  let controls: { time: { value: number }; origin: { value: THREE.Vector2 } } | null = null

  try {
    if (!nodeBased) throw new Error('node renderer not active')
    const built = await buildTslWater(amplitude)
    material = built.material
    controls = built.controls
  } catch (err) {
    console.warn('[apex] TSL water unavailable, using a flat material.', err)
    material = new THREE.MeshStandardMaterial({
      color: 0x123a4a,
      roughness: 0.18,
      metalness: 0.35,
      transparent: true,
      opacity: 0.88
    })
  }

  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = 'water'
  mesh.position.y = SEA_LEVEL
  mesh.frustumCulled = false

  let clock = 0
  const update = (dt: number, player: { x: number; z: number }): void => {
    clock += dt
    if (controls) {
      controls.time.value = clock
      // Snap the plane so it does not crawl, but keep the waves in world space.
      const x = Math.round(player.x / 50) * 50
      const z = Math.round(player.z / 50) * 50
      mesh.position.x = x
      mesh.position.z = z
      controls.origin.value.set(x, z)
    }
  }

  return {
    mesh,
    update,
    dispose: () => {
      geometry.dispose()
      material.dispose()
    }
  }
}

async function buildTslWater(amplitude: number): Promise<{
  material: THREE.Material
  controls: { time: { value: number }; origin: { value: THREE.Vector2 } }
}> {
  const { MeshStandardNodeMaterial } = await import('three/webgpu')
  const tsl = await import('three/tsl')
  const T = tsl as unknown as Record<string, any>

  const material = new MeshStandardNodeMaterial()
  material.transparent = true
  material.roughness = 0.12
  material.metalness = 0.35

  const uTime = T.uniform(0)
  const uOrigin = T.uniform(new THREE.Vector2(0, 0))

  // `uOrigin` is a node, not a JS object: swizzling the node gives the live
  // uniform, while `uOrigin.value` would bake today's value into the shader.
  const local = T.positionGeometry
  const wx = local.x.add(uOrigin.x)
  const wz = local.z.add(uOrigin.y)

  // Height and its two derivatives, accumulated across the four trains so the
  // normal is the true slope of the surface rather than a second guess at it.
  let height = T.float(0)
  let slopeX = T.float(0)
  let slopeZ = T.float(0)

  for (const wave of WAVES) {
    const phase = wx
      .mul(wave.dirX)
      .add(wz.mul(wave.dirZ))
      .add(uTime.mul(wave.speed))
      .mul(wave.freq)

    const amp = wave.amp * amplitude
    height = height.add(T.sin(phase).mul(amp))
    const cosine = T.cos(phase).mul(amp * wave.freq)
    slopeX = slopeX.add(cosine.mul(wave.dirX))
    slopeZ = slopeZ.add(cosine.mul(wave.dirZ))
  }

  material.positionNode = local.add(T.vec3(0, height, 0))
  // Negation as `0 - x`: `Node.negate()` is not part of the TSL surface, and an
  // undefined node here yields a NaN normal, which shades as flat white.
  material.normalNode = T.normalize(
    T.vec3(T.float(0).sub(slopeX), T.float(1.0), T.float(0).sub(slopeZ))
  )

  // Colour: deep water, shallow water, and foam on the crests.
  const deep = T.vec3(0.008, 0.042, 0.075)
  const shallow = T.vec3(0.03, 0.14, 0.2)
  const foam = T.vec3(0.66, 0.76, 0.8)

  // Foam only on the top of a crest. An earlier threshold of half the wave
  // height foamed most of the surface and the sea read as a white sheet.
  const crest = T.smoothstep(1.7 * amplitude, 2.5 * amplitude, height)
  const body = T.mix(deep, shallow, T.smoothstep(-2.2 * amplitude, 1.0 * amplitude, height))

  material.colorNode = T.mix(body, foam, crest.mul(0.4))
  material.emissiveNode = T.vec3(0.012, 0.05, 0.07).mul(T.smoothstep(0.0, 1.6 * amplitude, height))
  material.roughnessNode = T.mix(T.float(0.04), T.float(0.38), crest)

  return {
    material: material as unknown as THREE.Material,
    controls: { time: uTime, origin: uOrigin }
  }
}

import * as THREE from 'three'

/**
 * GPU particle pool.
 *
 * Stateless by design: a particle carries its spawn position, velocity, birth
 * time and lifetime, and the vertex shader integrates it. Nothing is stepped on
 * the CPU, nothing is read back, and the cost of a hundred thousand particles is
 * the same as the cost of ten — which is what makes the Batch 4 metric
 * reachable at all. It also means the same code runs on WebGPU and on the
 * WebGL2 fallback, because there is no compute pass to port.
 *
 * The emitter is written here rather than taken from `@interverse/three-particles`
 * because that package ships no licence. See DECISIONS D6.
 */

export interface BurstOptions {
  origin: { x: number; y: number; z: number }
  direction?: { x: number; y: number; z: number }
  count: number
  speed: number
  spread: number
  life: number
  size: number
  colour: [number, number, number]
  /** Downward acceleration, m/s². Negative falls. */
  gravity?: number
}

export class ParticleSystem {
  readonly points: THREE.Points
  readonly capacity: number
  private geometry: THREE.BufferGeometry
  private material: THREE.Material
  private timeNode: { value: number } | null = null
  private origin: Float32Array
  private velocity: Float32Array
  private birth: Float32Array
  private life: Float32Array
  private size: Float32Array
  private colour: Float32Array
  private cursor = 0
  private clock = 0
  private dirtyFrom = Number.POSITIVE_INFINITY
  private dirtyTo = -1
  /** Particles spawned since reset — the number the Batch 4 metric reports. */
  spawned = 0

  constructor(capacity = 100_000) {
    this.capacity = capacity
    this.origin = new Float32Array(capacity * 3)
    this.velocity = new Float32Array(capacity * 3)
    this.birth = new Float32Array(capacity).fill(-1000)
    this.life = new Float32Array(capacity).fill(1)
    this.size = new Float32Array(capacity)
    this.colour = new Float32Array(capacity * 3)

    this.geometry = new THREE.BufferGeometry()
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.origin, 3))
    this.geometry.setAttribute('aVel', new THREE.BufferAttribute(this.velocity, 3))
    this.geometry.setAttribute('aBirth', new THREE.BufferAttribute(this.birth, 1))
    this.geometry.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1))
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1))
    this.geometry.setAttribute('aColour', new THREE.BufferAttribute(this.colour, 3))
    // Particles are positioned by the shader, so the CPU-side bounds are useless.
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)

    const built = this.buildMaterial()
    this.material = built.material
    this.timeNode = built.timeNode
    this.nodeBased = built.nodeBased

    this.points = new THREE.Points(this.geometry, this.material)
    this.points.name = 'particles'
    this.points.frustumCulled = false
  }

  readonly nodeBased: boolean

  /** Spawn a burst. Writes only the touched slice of each attribute. */
  burst(options: BurstOptions): void {
    const count = Math.min(options.count, this.capacity)
    const dir = options.direction ?? { x: 0, y: 1, z: 0 }
    const gravity = options.gravity ?? -9.8
    void gravity

    const start = this.cursor
    for (let i = 0; i < count; i++) {
      const idx = (start + i) % this.capacity
      const i3 = idx * 3

      this.origin[i3] = options.origin.x
      this.origin[i3 + 1] = options.origin.y
      this.origin[i3 + 2] = options.origin.z

      // A burst is a directional throw plus a random scatter, not a cone around
      // +Y: adding a unit-sphere sample to the aim vector keeps the shape
      // pointing where the player aimed, which is the whole point of aiming.
      const theta = Math.random() * Math.PI * 2
      const z = Math.random() * 2 - 1
      const r = Math.sqrt(Math.max(0, 1 - z * z))
      const sx = r * Math.cos(theta)
      const sy = z
      const sz = r * Math.sin(theta)
      const speed = options.speed * (0.55 + Math.random() * 0.7)
      const scatter = options.spread * options.speed * 0.55

      this.velocity[i3] = dir.x * speed + sx * scatter
      this.velocity[i3 + 1] = dir.y * speed + sy * scatter
      this.velocity[i3 + 2] = dir.z * speed + sz * scatter

      this.birth[idx] = this.clock
      this.life[idx] = options.life * (0.7 + Math.random() * 0.6)
      this.size[idx] = options.size * (0.6 + Math.random() * 0.8)

      // Additive blending saturates fast: a hundred overlapping particles at
      // full colour read as white. Dimming each one keeps the hue visible.
      const tint = (0.5 + Math.random() * 0.5) * 0.42
      this.colour[i3] = options.colour[0] * tint
      this.colour[i3 + 1] = options.colour[1] * tint
      this.colour[i3 + 2] = options.colour[2] * tint
    }

    this.cursor = (start + count) % this.capacity
    this.spawned += count
    this.markDirty(start, (start + count - 1) % this.capacity, count)
  }

  update(dt: number): void {
    this.clock += dt
    if (this.timeNode) this.timeNode.value = this.clock
    if (this.dirtyTo >= 0) {
      this.flush()
    }
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }

  private markDirty(start: number, end: number, count: number): void {
    if (count >= this.capacity) {
      this.dirtyFrom = 0
      this.dirtyTo = this.capacity - 1
      return
    }
    this.dirtyFrom = Math.min(this.dirtyFrom, start)
    this.dirtyTo = Math.max(this.dirtyTo, end, start)
  }

  /** Upload only the slice that changed, not the whole 100K buffer. */
  private flush(): void {
    const from = this.dirtyFrom
    const to = this.dirtyTo
    this.dirtyFrom = Number.POSITIVE_INFINITY
    this.dirtyTo = -1
    if (to < 0) return

    const touch = (name: string, itemSize: number): void => {
      const attr = this.geometry.getAttribute(name) as THREE.BufferAttribute & {
        addUpdateRange?: (start: number, count: number) => void
      }
      // three renamed partial uploads across releases; either way, marking the
      // attribute dirty is what matters, and the range is an optimisation.
      if (typeof attr.addUpdateRange === 'function') {
        attr.addUpdateRange(from * itemSize, (to - from + 1) * itemSize)
      }
      attr.needsUpdate = true
    }
    touch('position', 3)
    touch('aVel', 3)
    touch('aBirth', 1)
    touch('aLife', 1)
    touch('aSize', 1)
    touch('aColour', 3)
  }

  private buildMaterial(): {
    material: THREE.Material
    nodeBased: boolean
    timeNode: { value: number } | null
  } {
    try {
      const built = buildTslPoints()
      return { material: built.material, nodeBased: true, timeNode: built.timeNode }
    } catch (err) {
      console.warn('[apex] TSL particle material unavailable, particles disabled.', err)
      return {
        material: new THREE.PointsMaterial({ size: 0.1, sizeAttenuation: true }),
        nodeBased: false,
        timeNode: null
      }
    }
  }
}

/**
 * The shader. Every particle is integrated analytically in the vertex stage:
 *
 *   p(t) = origin + velocity·t + ½·g·t²
 *
 * There is no state to step, so a burst costs one attribute upload and nothing
 * else. Fade is a function of the same `t`, which is why no particle ever needs
 * to be removed — it simply stops being drawn once its life is spent.
 */
function buildTslPoints(): { material: THREE.Material; timeNode: { value: number } } {
  // Loaded synchronously: these modules are already in the bundle because the
  // renderer pulled them in, and the alternative is an async constructor.
  const { PointsNodeMaterial } = require_webgpu()
  const tsl = require_tsl()
  const T = tsl as unknown as Record<string, any>

  const material = new PointsNodeMaterial()
  material.transparent = true
  material.depthWrite = false
  material.blending = THREE.AdditiveBlending

  // The node is the live handle: setting `.value` each frame is what advances
  // every particle at once. Passing a number here would freeze them.
  const uTime = T.uniform(0)
  const uGravity = T.uniform(-9.8)

  const birth = T.attribute('aBirth', 'float')
  const life = T.attribute('aLife', 'float')
  const vel = T.attribute('aVel', 'vec3')
  const size = T.attribute('aSize', 'float')
  const colour = T.attribute('aColour', 'vec3')
  const origin = T.positionGeometry

  const age = uTime.sub(birth)
  const t = T.clamp(age, 0.0, life)
  const alive = T.step(0.0, age).mul(T.step(age, life))

  const drift = vel.mul(t)
  const fall = T.vec3(0.0, uGravity.mul(t).mul(t).mul(0.5), 0.0)
  material.positionNode = origin.add(drift).add(fall)

  const fade = T.float(1.0).sub(t.div(life))
  material.sizeNode = size.mul(fade).mul(alive)
  material.colorNode = T.vec4(colour.mul(fade.mul(alive)), fade.mul(alive))

  return { material: material as unknown as THREE.Material, timeNode: uTime }
}

/** Late-bound module access: the node renderer is a separate chunk. */
let webgpuModule: Record<string, any> | null = null
let tslModule: Record<string, any> | null = null

export function primeParticleModules(
  webgpu: Record<string, any>,
  tsl: Record<string, any>
): void {
  webgpuModule = webgpu
  tslModule = tsl
}

function require_webgpu(): Record<string, any> {
  if (!webgpuModule) throw new Error('webgpu module not primed')
  return webgpuModule
}

function require_tsl(): Record<string, any> {
  if (!tslModule) throw new Error('tsl module not primed')
  return tslModule
}

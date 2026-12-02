import RAPIER from '@dimforge/rapier3d-compat'
import { generateLayout } from '../world/layout'

/**
 * Main-thread collider-only world, for *synchronous* queries.
 *
 * The worker owns simulation, but some questions have to be answered inside a
 * frame with no round trip: what is under the crosshair, where does the camera
 * boom hit, is there a surface for a decal. Those go here.
 *
 * This world contains static geometry only — no dynamic bodies, no stepping.
 * It is built lazily after first paint so it never delays boot.
 */

export interface RayHit {
  distance: number
  x: number
  y: number
  z: number
}

export class QueryWorld {
  private world: RAPIER.World | null = null
  private ray: RAPIER.Ray | null = null
  ready = false
  buildMs = 0

  async init(seed = 0xa9e7): Promise<void> {
    if (this.world) return
    const t0 = performance.now()
    await RAPIER.init()
    const world = new RAPIER.World({ x: 0, y: -24, z: 0 })

    const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -1, 0))
    world.createCollider(RAPIER.ColliderDesc.cuboid(600, 1, 600), groundBody)

    for (const o of generateLayout(seed)) {
      const rb = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed()
          .setTranslation(o.x, o.y, o.z)
          .setRotation(quat(o.yaw, o.tilt))
      )
      world.createCollider(RAPIER.ColliderDesc.cuboid(o.hx, o.hy, o.hz), rb)
    }

    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })
    this.world = world
    this.buildMs = performance.now() - t0
    this.ready = true
  }

  /** Cast a ray. Returns null on miss. Allocation-free apart from the result. */
  cast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxToi = 500): RayHit | null {
    if (!this.world || !this.ray) return null
    this.ray.origin = { x: ox, y: oy, z: oz }
    this.ray.dir = { x: dx, y: dy, z: dz }
    const hit = this.world.castRay(this.ray, maxToi, true)
    if (!hit) return null
    return {
      distance: hit.timeOfImpact,
      x: ox + dx * hit.timeOfImpact,
      y: oy + dy * hit.timeOfImpact,
      z: oz + dz * hit.timeOfImpact
    }
  }

  /** Height of the world directly under a point, or null. */
  groundAt(x: number, z: number): number | null {
    const hit = this.cast(x, 100, z, 0, -1, 0, 300)
    return hit ? hit.y : null
  }
}

function quat(yaw: number, tilt: number): { x: number; y: number; z: number; w: number } {
  const hy = yaw * 0.5
  const hx = tilt * 0.5
  const cy = Math.cos(hy)
  const sy = Math.sin(hy)
  const cx = Math.cos(hx)
  const sx = Math.sin(hx)
  return { x: cy * sx, y: sy * cx, z: -sy * sx, w: cy * cx }
}

import RAPIER from '@dimforge/rapier3d-compat'
import { generateLayout } from '../world/layout'
import { loadTerrainSource, terrainSourceSync, type TerrainSource } from '../world/terrain-source'

/**
 * Main-thread collider-only world, for *synchronous* queries.
 *
 * The worker owns simulation, but some questions have to be answered inside a
 * frame with no round trip: what is under the crosshair, where does the camera
 * boom hit, is there a surface for a decal. Those go here.
 *
 * Static geometry only — no dynamic bodies, no stepping. The terrain heightfield
 * is coarser than the worker's (64 cells against 160): this world answers
 * questions about where a wall is, not where the player's feet are.
 */

export interface RayHit {
  distance: number
  x: number
  y: number
  z: number
}

const REGION = 640
const REGION_RES = 64

export class QueryWorld {
  private world: RAPIER.World | null = null
  private ray: RAPIER.Ray | null = null
  private source: TerrainSource | null = null
  private seed = 0xa9e7
  private terrainBody: RAPIER.RigidBody | null = null
  private centre = { x: 0, z: 0 }
  ready = false
  buildMs = 0

  async init(seed = 0xa9e7): Promise<void> {
    if (this.world) return
    const t0 = performance.now()
    this.seed = seed
    await RAPIER.init()
    this.source = await loadTerrainSource()

    const world = new RAPIER.World({ x: 0, y: -24, z: 0 })
    this.world = world
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })

    this.buildTerrain(0, 0)

    for (const o of generateLayout(seed, (x, z) => this.groundY(x, z))) {
      const rb = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(o.x, o.y, o.z).setRotation(quat(o.yaw, o.tilt))
      )
      world.createCollider(RAPIER.ColliderDesc.cuboid(o.hx, o.hy, o.hz), rb)
    }

    this.buildMs = performance.now() - t0
    this.ready = true
  }

  /** Rebuild the heightfield if the player has left the region. */
  follow(x: number, z: number): void {
    if (!this.world || !this.ready) return
    const drift = Math.max(Math.abs(x - this.centre.x), Math.abs(z - this.centre.z))
    if (drift < REGION * 0.2) return
    const cell = REGION * 0.5
    this.buildTerrain(Math.round(x / cell) * cell, Math.round(z / cell) * cell)
  }

  /** Cast a ray. Returns null on miss. */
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
    const hit = this.cast(x, 600, z, 0, -1, 0, 1200)
    return hit ? hit.y : null
  }

  private groundY(x: number, z: number): number {
    const s = this.source ?? terrainSourceSync()
    return s.height(this.seed, x, z)
  }

  private buildTerrain(cx: number, cz: number): void {
    if (!this.world) return
    const s = this.source ?? terrainSourceSync()

    if (this.terrainBody) {
      this.world.removeRigidBody(this.terrainBody)
      this.terrainBody = null
    }

    const n = REGION_RES
    const step = REGION / n
    const half = REGION / 2
    // Indexed [xIndex * (n + 1) + zIndex] — see the note in the physics worker.
    const heights = new Float32Array((n + 1) * (n + 1))
    for (let xi = 0; xi <= n; xi++) {
      const x = cx - half + xi * step
      for (let zi = 0; zi <= n; zi++) {
        const z = cz - half + zi * step
        heights[xi * (n + 1) + zi] = s.height(this.seed, x, z)
      }
    }

    this.terrainBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(cx, 0, cz)
    )
    this.world.createCollider(
      RAPIER.ColliderDesc.heightfield(n, n, heights, { x: REGION, y: 1, z: REGION }),
      this.terrainBody
    )
    this.centre = { x: cx, z: cz }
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

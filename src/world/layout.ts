import { Rng } from './rng'

/**
 * Deterministic obstacle layout.
 *
 * One source of truth consumed twice: the physics worker turns each entry into
 * a Rapier collider, the renderer turns the same entry into a mesh. If the two
 * ever disagree, the player collides with air — so nothing is allowed to
 * generate geometry anywhere else.
 *
 * Batch 2 replaces this with streamed quadtree terrain from
 * `AskAlice/threejs-worldgen`; the shape of this module is the seam it plugs
 * into.
 */

export interface Obstacle {
  /** Centre of the box in world space. */
  x: number
  y: number
  z: number
  /** Half-extents. */
  hx: number
  hy: number
  hz: number
  /** Rotation in radians: yaw around Y, then tilt around X (ramps). */
  yaw: number
  tilt: number
  kind: 'block' | 'pillar' | 'ramp'
}

export const WORLD_HALF_EXTENT = 400
export const SPAWN = { x: 0, y: 3.2, z: 6 }

/**
 * @param groundY Height of the ground at a world position. Props are seated on
 *   it, so the same layout stands correctly on any terrain. The physics worker
 *   and the renderer must pass the same function or props will float.
 */
export function generateLayout(
  seed = 0xa9e7,
  groundY?: (x: number, z: number) => number,
  centre: { x: number; z: number } = { x: 0, z: 0 }
): Obstacle[] {
  const rng = new Rng(seed)
  const out: Obstacle[] = []
  const seat = (x: number, z: number, halfHeight: number): number =>
    (groundY ? groundY(x, z) : 0) + halfHeight

  // Ring of pillars — the collision test the capsule must slide around.
  const pillars = 14
  for (let i = 0; i < pillars; i++) {
    const a = (i / pillars) * Math.PI * 2
    const r = 16 + (i % 3) * 2.5
    const h = rng.range(3, 7)
    const px = centre.x + Math.cos(a) * r
    const pz = centre.z + Math.sin(a) * r
    out.push({
      x: px,
      y: seat(px, pz, h / 2),
      z: pz,
      hx: 0.9,
      hy: h / 2,
      hz: 0.9,
      yaw: a,
      tilt: 0,
      kind: 'pillar'
    })
  }

  // Scattered blocks at varied heights — step-up and slide tests.
  for (let i = 0; i < 26; i++) {
    const a = rng.range(0, Math.PI * 2)
    const r = rng.range(24, 78)
    const hx = rng.range(1.2, 4.5)
    const hy = rng.range(0.6, 3.4)
    const hz = rng.range(1.2, 4.5)
    const bx = centre.x + Math.cos(a) * r
    const bz = centre.z + Math.sin(a) * r
    out.push({
      x: bx,
      y: seat(bx, bz, hy),
      z: bz,
      hx,
      hy,
      hz,
      yaw: rng.range(0, Math.PI),
      tilt: 0,
      kind: 'block'
    })
  }

  // Four ramps, each tilted 22° — slope climb angle and snap-to-ground tests.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 8
    const r = 30
    const rx = centre.x + Math.cos(a) * r
    const rz = centre.z + Math.sin(a) * r
    out.push({
      x: rx,
      y: seat(rx, rz, 1.35),
      z: rz,
      hx: 6,
      hy: 0.35,
      hz: 5,
      yaw: a,
      tilt: 0.384,
      kind: 'ramp'
    })
  }

  return out
}

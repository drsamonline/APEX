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

export function generateLayout(seed = 0xa9e7): Obstacle[] {
  const rng = new Rng(seed)
  const out: Obstacle[] = []

  // Ring of pillars — the collision test the capsule must slide around.
  const pillars = 14
  for (let i = 0; i < pillars; i++) {
    const a = (i / pillars) * Math.PI * 2
    const r = 16 + (i % 3) * 2.5
    const h = rng.range(3, 7)
    out.push({
      x: Math.cos(a) * r,
      y: h / 2,
      z: Math.sin(a) * r,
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
    out.push({
      x: Math.cos(a) * r,
      y: hy,
      z: Math.sin(a) * r,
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
    out.push({
      x: Math.cos(a) * r,
      y: 1.35,
      z: Math.sin(a) * r,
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

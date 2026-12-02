import type { TerrainSource } from './terrain-source'

/**
 * Pick a spawn point that a person would actually stand on.
 *
 * Sampling the height at the origin is not good enough: with this seed the
 * origin lands on a 154 m peak, so the player starts in snow with no idea what
 * the world looks like. This walks outwards in rings and takes the first spot
 * that is low enough to be habitable and flat enough to walk on.
 *
 * Deterministic, so every client and the authoritative shard agree.
 */
export interface SpawnPoint {
  x: number
  z: number
  y: number
}

export function findSpawn(
  source: TerrainSource,
  seed: number,
  options: { minHeight?: number; maxHeight?: number; maxSlope?: number; searchRadius?: number } = {}
): SpawnPoint {
  const minHeight = options.minHeight ?? 6
  const maxHeight = options.maxHeight ?? 26
  const maxSlope = options.maxSlope ?? 0.22
  const searchRadius = options.searchRadius ?? 2400

  const slopeAt = (x: number, z: number): number => {
    const d = 4
    const hx = source.height(seed, x + d, z) - source.height(seed, x - d, z)
    const hz = source.height(seed, x, z + d) - source.height(seed, x, z - d)
    return Math.hypot(hx, hz) / (2 * d)
  }

  const consider = (x: number, z: number): SpawnPoint | null => {
    const y = source.height(seed, x, z)
    if (y < minHeight || y > maxHeight) return null
    if (slopeAt(x, z) > maxSlope) return null
    return { x, z, y }
  }

  const first = consider(0, 0)
  if (first) return first

  for (let r = 24; r <= searchRadius; r += 24) {
    const steps = Math.max(8, Math.round(r / 12))
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2
      const hit = consider(Math.cos(a) * r, Math.sin(a) * r)
      if (hit) return hit
    }
  }

  // Nothing suitable: fall back to the highest flat-ish point found, so the
  // player still lands on solid ground.
  let best: SpawnPoint = { x: 0, z: 0, y: source.height(seed, 0, 0) }
  let bestSlope = Number.POSITIVE_INFINITY
  for (let r = 0; r <= searchRadius; r += 48) {
    const steps = Math.max(8, Math.round(r / 24))
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r
      const s = slopeAt(x, z)
      if (s < bestSlope) {
        bestSlope = s
        best = { x, z, y: source.height(seed, x, z) }
      }
    }
  }
  return best
}

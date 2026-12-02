/**
 * TypeScript mirror of `crates/apex-terrain/src/lib.rs`.
 *
 * Kept bit-for-bit close to the Rust: same hash, same octave count, same
 * lacunarity, same operation order. It exists so terrain can be generated when
 * the WASM module has not been built, and so the Rust has something to be
 * checked against.
 */

export const BIOME = {
  WATER: 0,
  SAND: 1,
  GRASS: 2,
  FOREST: 3,
  ROCK: 4,
  SNOW: 5
} as const

const smooth = (t: number): number => t * t * (3 - 2 * t)

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** Deterministic 2D hash → [0,1). Mirrors Rust `hash2`, including the u32 wrap. */
function hash2(ix: number, iz: number, seed: number): number {
  let h = (seed ^ Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iz, 0x165667b1)) >>> 0
  h ^= h >>> 15
  h = Math.imul(h, 0x2c1b3c6d) >>> 0
  h ^= h >>> 12
  h = Math.imul(h, 0x297a2d39) >>> 0
  h ^= h >>> 15
  return (h & 0x00ffffff) / 16777215
}

export function valueNoise(x: number, z: number, seed: number): number {
  const x0 = Math.floor(x)
  const z0 = Math.floor(z)
  const fx = x - x0
  const fz = z - z0

  const a = hash2(x0, z0, seed)
  const b = hash2(x0 + 1, z0, seed)
  const c = hash2(x0, z0 + 1, seed)
  const d = hash2(x0 + 1, z0 + 1, seed)

  const u = smooth(fx)
  const v = smooth(fz)
  const ab = a + (b - a) * u
  const cd = c + (d - c) * u
  return ab + (cd - ab) * v
}

export function fbm(x: number, z: number, seed: number, octaves: number): number {
  let amp = 1
  let freq = 1
  let sum = 0
  let norm = 0
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(x * freq, z * freq, (seed ^ Math.imul(o, 0x9e3779b9)) >>> 0) * amp
    norm += amp
    amp *= 0.5
    freq *= 2.03
  }
  return sum / norm
}

export function height(seed: number, x: number, z: number): number {
  const continent = fbm(x * 0.00055, z * 0.00055, seed, 4)
  const continental = (continent - 0.42) * 3.2

  const hills = fbm(x * 0.006, z * 0.006, (seed ^ 0x51) >>> 0, 5) - 0.5

  const ridgeNoise = fbm(x * 0.0022, z * 0.0022, (seed ^ 0xa7) >>> 0, 4)
  const ridge = 1 - Math.abs(2 * ridgeNoise - 1)
  const mountainMask = smoothstep(0.58, 0.88, continent)

  let h = continental * 26 + hills * 14 + ridge * ridge * 130 * mountainMask

  const river = fbm(x * 0.0016, z * 0.0016, (seed ^ 0x3c) >>> 0, 3)
  const carve = smoothstep(0.035, 0, Math.abs(river - 0.5))
  h -= carve * 18

  return h
}

export function moisture(seed: number, x: number, z: number): number {
  return fbm(x * 0.0031, z * 0.0031, (seed ^ 0x77) >>> 0, 3)
}

export function biome(h: number, slope: number, moist: number): number {
  if (h < 0.5) return BIOME.WATER
  if (h < 3.5) return BIOME.SAND
  if (slope > 0.55) return BIOME.ROCK
  if (h > 128) return BIOME.SNOW
  if (h > 84) return BIOME.ROCK
  if (moist > 0.55) return BIOME.FOREST
  return BIOME.GRASS
}

/** `(res+1)^2` heights, row-major in z then x: index = j*(res+1) + i. */
export function chunk(seed: number, x0: number, z0: number, size: number, res: number): Float32Array {
  const n = res + 1
  const step = size / res
  const out = new Float32Array(n * n)
  for (let j = 0; j < n; j++) {
    const z = z0 + j * step
    for (let i = 0; i < n; i++) {
      out[j * n + i] = height(seed, x0 + i * step, z)
    }
  }
  return out
}

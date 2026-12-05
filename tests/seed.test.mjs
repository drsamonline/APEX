import test from 'node:test'
import assert from 'node:assert/strict'
import { chunk, height, biome, moisture } from '../.test-build/world/heightmap.js'

/**
 * Seed sweep.
 *
 * The procedural-gen skill's headline check: one seed reproduces one world, and
 * different seeds produce genuinely different worlds. A generator that ignores
 * the seed, or that reads global randomness, fails here.
 */
const digest = (seed) => {
  const grid = chunk(seed, 0, 0, 256, 16)
  let sum = 0
  for (let i = 0; i < grid.length; i++) sum = (sum * 31 + Math.round(grid[i] * 1000)) % 2147483647
  return sum
}

test('the same seed produces the same terrain, twice', () => {
  for (const seed of [1, 42, 0xa9e7, 999999]) {
    assert.equal(digest(seed), digest(seed), `seed ${seed} is not deterministic`)
  }
})

test('a sweep of 200 seeds gives 200 different worlds', () => {
  const seen = new Set()
  for (let seed = 0; seed < 200; seed++) seen.add(digest(seed))
  // A collision here means the seed is not reaching the generator.
  assert.ok(seen.size >= 198, `${seen.size} distinct worlds from 200 seeds`)
})

test('heights stay in a plausible range for every seed', () => {
  for (let seed = 0; seed < 50; seed++) {
    const grid = chunk(seed, 0, 0, 256, 8)
    for (const h of grid) {
      assert.ok(Number.isFinite(h), `seed ${seed} produced a non-finite height`)
      assert.ok(h > -200 && h < 900, `seed ${seed} produced ${h} m`)
    }
  }
})

test('a seed does not flatten the world', () => {
  for (const seed of [3, 77, 1234]) {
    let min = Infinity
    let max = -Infinity
    for (let i = 0; i < 400; i++) {
      const h = height(seed, i * 7.3, i * 3.1)
      min = Math.min(min, h)
      max = Math.max(max, h)
    }
    assert.ok(max - min > 20, `seed ${seed} relief is only ${(max - min).toFixed(1)} m`)
  }
})

test('elevation and moisture are not the same field', () => {
  // Correlated fields put every biome in the same band.
  let same = 0
  for (let i = 0; i < 200; i++) {
    const x = i * 11.7
    const z = i * 5.3
    const h = height(42, x, z)
    const m = moisture(42, x, z)
    if (Math.abs(h / 100 - m) < 0.02) same++
  }
  assert.ok(same < 40, `${same} of 200 samples correlate elevation with moisture`)
})

test('biomes are varied, not one value everywhere', () => {
  const seen = new Set()
  for (let i = 0; i < 2000; i++) {
    const x = i * 13.1
    const z = i * 7.7
    const h = height(42, x, z)
    const m = moisture(42, x, z)
    seen.add(biome(h, 0.2, m))
  }
  assert.ok(seen.size >= 3, `only ${seen.size} biome(s) in 2000 samples`)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { Rng } from '../.test-build/world/rng.js'

test('the same seed gives the same sequence', () => {
  const a = new Rng(12345)
  const b = new Rng(12345)
  for (let i = 0; i < 50; i++) assert.equal(a.next(), b.next())
})

test('different seeds diverge', () => {
  const a = new Rng(1)
  const b = new Rng(2)
  let same = 0
  for (let i = 0; i < 50; i++) if (a.next() === b.next()) same++
  assert.ok(same < 3, `${same} of 50 identical`)
})

test('values stay in the unit interval', () => {
  const rng = new Rng(7)
  for (let i = 0; i < 5000; i++) {
    const v = rng.next()
    assert.ok(v >= 0 && v < 1, `${v} out of range`)
  }
})

test('a range helper respects its bounds', () => {
  const rng = new Rng(99)
  for (let i = 0; i < 1000; i++) {
    const v = rng.range(-4, 12)
    assert.ok(v >= -4 && v <= 12, `${v} out of range`)
  }
})

test('the distribution is not lopsided', () => {
  const rng = new Rng(2024)
  let sum = 0
  const n = 20000
  for (let i = 0; i < n; i++) sum += rng.next()
  const mean = sum / n
  assert.ok(Math.abs(mean - 0.5) < 0.02, `mean ${mean}`)
})

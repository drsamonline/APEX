import test from 'node:test'
import assert from 'node:assert/strict'
import { JitterMeter } from '../.test-build/metrics/jitter.js'

test('a render that matches the simulation has no jitter', () => {
  const m = new JitterMeter()
  for (let i = 0; i < 60; i++) m.push(i, i, i, i)
  assert.ok(m.mean < 0.000001, `${m.mean} m`)
})

test('a constant offset is not jitter', () => {
  // The renderer sitting 10 mm behind the simulation every frame is a lag, not
  // a stutter: the two moved the same distance, so the meter should be quiet.
  const m = new JitterMeter()
  for (let i = 0; i < 60; i++) m.push(i * 0.5, 0, i * 0.5 + 0.01, 0)
  assert.ok(m.mean < 0.000001, `${m.mean} m`)
})

test('a render that moves a different distance reports jitter', () => {
  const m = new JitterMeter()
  for (let i = 0; i < 60; i++) m.push(i * 0.5, 0, i * 0.52, 0) // 20 mm of disagreement
  assert.ok(m.mean > 0.005, `${m.mean} m`)
})

test('a teleport is not jitter', () => {
  const m = new JitterMeter()
  for (let i = 0; i < 30; i++) m.push(i, 0, i, 0)
  m.push(9000, 0, 0, 0) // a discontinuity, not a stutter
  for (let i = 0; i < 30; i++) m.push(i, 0, i, 0)
  assert.ok(m.mean < 0.001, `${m.mean} m after a teleport`)
})

test('reset clears the history', () => {
  const m = new JitterMeter()
  for (let i = 0; i < 60; i++) m.push(0, 0, 5, 0)
  m.reset()
  assert.equal(m.mean, 0)
})

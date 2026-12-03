import test from 'node:test'
import assert from 'node:assert/strict'
import { Ocean } from '../.test-build/render/ocean/spectrum.js'

test('the same time produces the same field', () => {
  const a = new Ocean({ size: 32 })
  const b = new Ocean({ size: 32 })
  const fa = a.update(1.25)
  const fb = b.update(1.25)
  for (let i = 0; i < fa.height.length; i++) {
    assert.equal(fa.height[i], fb.height[i])
  }
})

test('the field is normalised to a visible range', () => {
  const ocean = new Ocean({ size: 32, amplitude: 1 })
  const field = ocean.update(0.5)
  let peak = 0
  for (const h of field.height) peak = Math.max(peak, Math.abs(h))
  assert.ok(peak > 0.5, `peak ${peak} too flat`)
  assert.ok(peak < 2, `peak ${peak} too tall`)
})

test('the sea moves over time', () => {
  const ocean = new Ocean({ size: 32 })
  const a = ocean.update(0).height.slice()
  const b = ocean.update(0.4).height.slice()
  let moved = 0
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-6) moved++
  assert.ok(moved > a.length * 0.5, `only ${moved} of ${a.length} cells changed`)
})

test('sampling wraps and stays finite', () => {
  const ocean = new Ocean({ size: 32, tile: 600 })
  ocean.update(0.2)
  for (const [x, z] of [[0, 0], [599, 599], [-1200, 900], [1e6, -1e6]]) {
    const h = ocean.sampleHeight(x, z)
    assert.ok(Number.isFinite(h), `sample at ${x},${z} is ${h}`)
    assert.ok(Math.abs(h) < 5, `sample at ${x},${z} is ${h}`)
  }
})

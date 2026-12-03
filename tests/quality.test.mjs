import test from 'node:test'
import assert from 'node:assert/strict'
import { PROFILES, detectQuality } from '../.test-build/core/quality.js'

test('every profile names a complete set of knobs', () => {
  for (const [name, profile] of Object.entries(PROFILES)) {
    assert.ok(profile.pixelRatioCap > 0, `${name}: pixelRatioCap`)
    assert.ok(profile.terrainViewDistance > 0, `${name}: terrainViewDistance`)
    assert.ok(profile.terrainChunkRes > 0, `${name}: terrainChunkRes`)
    assert.ok(profile.drawCallBudget > 0, `${name}: drawCallBudget`)
    assert.ok(profile.particlesPerCast > 0, `${name}: particlesPerCast`)
    assert.ok(profile.particles >= profile.particlesPerCast, `${name}: the pool must hold one cast`)
  }
})

test('the presets get more expensive in order', () => {
  const low = PROFILES.low
  const medium = PROFILES.medium
  const high = PROFILES.high
  assert.ok(low.drawCallBudget < medium.drawCallBudget, 'low < medium draws')
  assert.ok(medium.drawCallBudget < high.drawCallBudget, 'medium < high draws')
  assert.ok(low.terrainViewDistance < high.terrainViewDistance, 'low < high view distance')
  assert.ok(low.particlesPerCast < high.particlesPerCast, 'low < high particles')
})

test('detection returns a real preset', () => {
  const q = detectQuality()
  assert.ok(['low', 'medium', 'high'].includes(q), q)
})

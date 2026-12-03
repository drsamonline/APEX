import test from 'node:test'
import assert from 'node:assert/strict'
import { panGain, BEDS, Sfx } from '../.test-build/audio/sfx.js'

test('a sound at the listener is centred and loud', () => {
  const g = panGain({ x: 0, z: 0 }, { x: 0, z: 0, yaw: 0 })
  assert.ok(g, 'a sound at zero distance should be audible')
  assert.ok(Math.abs(g.gain - 1) < 0.35, `gain ${g.gain}`)
  assert.ok(Math.abs(g.pan) < 0.15, `pan ${g.pan}`)
})

test('a sound to the left is louder on the left', () => {
  // Facing -Z, the listener's left is -X.
  const left = panGain({ x: -8, z: -4 }, { x: 0, z: 0, yaw: 0 })
  const right = panGain({ x: 8, z: -4 }, { x: 0, z: 0, yaw: 0 })
  assert.ok(left && right)
  assert.ok(left.pan < right.pan, `left ${left.pan} should be below right ${right.pan}`)
})

test('turning the listener swaps the sides', () => {
  const facingForward = panGain({ x: -8, z: 0 }, { x: 0, z: 0, yaw: 0 })
  const facingBack = panGain({ x: -8, z: 0 }, { x: 0, z: 0, yaw: Math.PI })
  assert.ok(facingForward && facingBack)
  assert.ok(facingForward.pan * facingBack.pan < 0, 'the sides should swap')
})

test('a sound out of earshot is silent, not absent', () => {
  // The API returns a gain rather than null: callers decide what silence means.
  const far = panGain({ x: 4000, z: 4000 }, { x: 0, z: 0, yaw: 0 })
  assert.ok(far)
  assert.equal(far.gain, 0, `gain ${far.gain}`)
})

test('every bed the director asks for exists', () => {
  for (const name of ['wind', 'gale', 'valley', 'water', 'hum', 'rain', 'snow']) {
    assert.ok(BEDS[name], `missing bed: ${name}`)
    assert.ok(BEDS[name].level > 0, `bed ${name} has no level`)
  }
})

test('the engine survives having no WebAudio at all', () => {
  // Node has no AudioContext. A browser with audio blocked looks the same from
  // inside the class, and neither should throw.
  const sfx = new Sfx()
  assert.doesNotThrow(() => sfx.init())
  assert.doesNotThrow(() => sfx.play('ui'))
  assert.doesNotThrow(() => sfx.setTension(0.5))
  assert.doesNotThrow(() => sfx.startBed('wind', 0.5))
  assert.doesNotThrow(() => sfx.stopBed())
  assert.equal(sfx.bedKind, null, 'no bed should start without a context')
})

test('the volume control is bounded', () => {
  const sfx = new Sfx()
  sfx.init()
  sfx.setVolume(5)
  assert.ok(sfx.volume <= 1, `volume ${sfx.volume}`)
  sfx.setVolume(-2)
  assert.ok(sfx.volume >= 0, `volume ${sfx.volume}`)
})

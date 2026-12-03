import test from 'node:test'
import assert from 'node:assert/strict'
import { createCharacter } from '../.test-build/render/character.js'

const pose = (character, ticks, state, dt = 1 / 60) => {
  for (let i = 0; i < ticks; i++) character.update(dt, state)
}

const still = { speed: 0, flying: false, grounded: true, vertical: 0 }

test('a character that is not moving idles', () => {
  const c = createCharacter()
  pose(c, 60, still)
  assert.equal(c.state, 'idle')
  c.dispose()
})

test('speed picks the gait, and the thresholds are where the code says', () => {
  // < 3.2 walk · < 7.4 run · else sprint. Asserting the boundaries themselves,
  // because a gait that starts a metre per second early is invisible in a
  // screenshot and obvious in a number.
  const cases = [
    [2.5, 'walk'],
    [3.1, 'walk'],
    [3.3, 'run'],
    [6, 'run'],
    [7.3, 'run'],
    [7.5, 'sprint'],
    [14, 'sprint']
  ]
  for (const [speed, expected] of cases) {
    const c = createCharacter()
    pose(c, 90, { speed, flying: false, grounded: true, vertical: 0 })
    assert.equal(c.state, expected, `${speed} m/s should be ${expected}, got ${c.state}`)
    c.dispose()
  }
})

test('leaving the ground changes the pose', () => {
  const c = createCharacter()
  pose(c, 60, { speed: 6, flying: false, grounded: false, vertical: 4 })
  assert.equal(c.state, 'air')
  c.dispose()
})

test('flight wins over everything', () => {
  const c = createCharacter()
  pose(c, 60, { speed: 12, flying: true, grounded: false, vertical: 2 })
  assert.equal(c.state, 'fly')
  c.dispose()
})

test('the blend weights always sum to one', () => {
  const c = createCharacter()
  const states = [
    still,
    { speed: 3, flying: false, grounded: true, vertical: 0 },
    { speed: 12, flying: false, grounded: true, vertical: 0 },
    { speed: 5, flying: false, grounded: false, vertical: -6 },
    { speed: 9, flying: true, grounded: false, vertical: 3 }
  ]
  for (const s of states) {
    pose(c, 40, s)
    const total = Object.values(c.weights).reduce((a, b) => a + b, 0)
    assert.ok(Math.abs(total - 1) < 1e-6, `weights sum to ${total} in ${c.state}`)
  }
  c.dispose()
})

test('nothing goes NaN after a minute of varied input', () => {
  const c = createCharacter()
  for (let i = 0; i < 3600; i++) {
    const phase = i % 240
    c.update(1 / 60, {
      speed: phase < 80 ? 0 : phase < 160 ? 7 : 15,
      flying: phase > 200,
      grounded: phase < 100,
      vertical: Math.sin(i * 0.1) * 8
    })
  }
  const bad = []
  c.group.traverse((node) => {
    for (const v of node.matrix.elements) if (!Number.isFinite(v)) bad.push(node.name || node.type)
  })
  assert.deepEqual(bad, [], `non-finite matrices on: ${bad.join(', ')}`)
  c.dispose()
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { Director } from '../.test-build/ai/brain.js'

const run = (d, ticks, speed, altitude, casts, dt = 1 / 60) => {
  for (let i = 0; i < ticks; i++) d.update(speed, altitude, casts, dt)
  return d
}

test('standing still leaves the world quiet', () => {
  const d = run(new Director(), 300, 0, 20, 0)
  assert.ok(d.tension < 0.25, `tension ${d.tension}`)
})

test('moving fast raises tension', () => {
  const calm = run(new Director(), 300, 0, 20, 0)
  const busy = run(new Director(), 300, 26, 180, 2)
  assert.ok(busy.tension > calm.tension + 0.2, `${calm.tension} vs ${busy.tension}`)
})

test('tension never jumps in a single frame', () => {
  const d = new Director()
  let last = d.tension
  for (let i = 0; i < 200; i++) {
    d.update(26, 200, 3, 1 / 60)
    assert.ok(Math.abs(d.tension - last) < 0.05, `jumped ${d.tension - last} in one frame`)
    last = d.tension
  }
})

test('tension stays inside its bounds for absurd input', () => {
  const d = new Director()
  for (let i = 0; i < 600; i++) d.update(1e6, 1e6, 1e6, 1)
  assert.ok(d.tension >= 0 && d.tension <= 1, `tension ${d.tension}`)
  for (let i = 0; i < 600; i++) d.update(-1e6, -1e6, -1e6, 1)
  assert.ok(d.tension >= 0 && d.tension <= 1, `tension ${d.tension}`)
})

test('the spawn rate follows the tension and stays bounded', () => {
  const d = run(new Director(), 600, 26, 200, 3)
  assert.ok(d.spawnRate >= 0.25 && d.spawnRate <= 2, `spawnRate ${d.spawnRate}`)
  assert.ok(d.spawnRate > 0.6, `a busy world should spawn faster than ${d.spawnRate}`)
})

test('quiet time lifts the tension on its own, but only so far', () => {
  const d = new Director()
  run(d, 60 * 60, 0, 20, 0) // a minute of nothing
  assert.ok(d.tension > 0.15, 'the director should get restless')
  assert.ok(d.tension <= 0.45, `but not panicky: ${d.tension}`)
})

test('it settles back down when the player calms down', () => {
  const d = run(new Director(), 300, 26, 200, 3)
  const hot = d.tension
  run(d, 60 * 20, 0, 20, 0)
  assert.ok(d.tension < hot, `${hot} should fall, got ${d.tension}`)
})

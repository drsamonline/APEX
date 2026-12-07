import test from 'node:test'
import assert from 'node:assert/strict'
import { TsCore } from '../.test-build/sim/ts-core.js'
import { FIXED_DT, INPUT, STATE, STATE_LEN, SX, SY, SZ, SBITS } from '../.test-build/sim/types.js'

/**
 * Flight, in the simulation rather than on a screen.
 *
 * Every flight complaint is a wall-clock measurement on a machine that may be
 * running at half a frame a second, where one second of real time is a fraction
 * of a second of simulation. These run the core directly for a fixed number of
 * ticks, so the answer is the same on any machine.
 */
const run = (ticks, bits, startY = 40) => {
  const core = new TsCore()
  core.setPosition(0, startY, 0)
  const buf = new Float32Array(STATE_LEN)
  for (let i = 0; i < ticks; i++) core.tick(bits, 0, FIXED_DT)
  core.read(buf)
  return { y: buf[SY], x: buf[SX], z: buf[SZ], flying: (buf[SBITS] & STATE.FLYING) !== 0 }
}

test('holding jump in flight climbs', () => {
  const up = run(60, INPUT.FLY | INPUT.JUMP)
  assert.ok(up.y > 40 + 2, `climbed only ${(up.y - 40).toFixed(2)} m in one second`)
  assert.ok(up.flying, 'the flying flag should be set')
})

test('holding descend in flight drops', () => {
  const down = run(60, INPUT.FLY | INPUT.DESCEND)
  assert.ok(down.y < 40 - 2, `descended only ${(40 - down.y).toFixed(2)} m in one second`)
})

test('neither key holds altitude', () => {
  const hover = run(60, INPUT.FLY)
  assert.ok(Math.abs(hover.y - 40) < 0.6, `drifted ${(hover.y - 40).toFixed(2)} m while hovering`)
})

test('climb and descend are symmetric', () => {
  const up = run(60, INPUT.FLY | INPUT.JUMP).y - 40
  const down = 40 - run(60, INPUT.FLY | INPUT.DESCEND).y
  assert.ok(Math.abs(up - down) < 0.5, `climb ${up.toFixed(2)} m vs descend ${down.toFixed(2)} m`)
})

test('not flying means gravity wins', () => {
  const fall = run(60, 0)
  assert.ok(fall.y < 40 - 5, `fell only ${(40 - fall.y).toFixed(2)} m in one second`)
})

test('flight moves horizontally faster than walking', () => {
  const fly = run(60, INPUT.FLY | INPUT.FORWARD)
  const walk = run(60, INPUT.FORWARD)
  const flyDist = Math.hypot(fly.x, fly.z)
  const walkDist = Math.hypot(walk.x, walk.z)
  assert.ok(flyDist > walkDist, `flight ${flyDist.toFixed(2)} m vs walk ${walkDist.toFixed(2)} m`)
})

test('flight does not sink over a long hover', () => {
  // Ten seconds of hovering: a constant downward force would show here even if
  // one second looked acceptable.
  const hover = run(600, INPUT.FLY)
  assert.ok(Math.abs(hover.y - 40) < 1, `sank ${(40 - hover.y).toFixed(2)} m over ten seconds`)
})

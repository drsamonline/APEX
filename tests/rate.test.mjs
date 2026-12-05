import test from 'node:test'
import assert from 'node:assert/strict'
import { TsCore } from '../.test-build/sim/ts-core.js'
import { FixedStepClock } from '../.test-build/core/clock.js'
import { FIXED_DT, INPUT, STATE_LEN, SX, SY, SZ } from '../.test-build/sim/types.js'

/**
 * Frame-rate independence.
 *
 * The physics-tuning skill's rate probe: run the same input for the same amount
 * of simulated time at two very different frame rates and the position must
 * match. A simulation that reads the frame `dt` diverges; one that runs in the
 * fixed step does not.
 */
const runFor = (seconds, frameHz) => {
  const core = new TsCore()
  const clock = new FixedStepClock(60)
  const buf = new Float32Array(STATE_LEN)
  const frameDt = 1 / frameHz
  const frames = Math.round(seconds * frameHz)
  let now = 0

  // Prime it, exactly as the frame loop does: the first advance() establishes
  // the baseline and runs no steps. Skipping it loses a whole frame, which at
  // 30 fps is two ticks.
  clock.advance(0)

  let ticks = 0
  for (let f = 0; f < frames; f++) {
    now += frameDt * 1000
    const steps = clock.advance(now)
    ticks += steps
    for (let i = 0; i < steps; i++) {
      // The same input for the same simulated time, whatever the frame rate.
      core.tick(INPUT.FORWARD | INPUT.SPRINT, 0, FIXED_DT)
    }
  }
  core.read(buf)
  return { x: buf[SX], y: buf[SY], z: buf[SZ], ticks }
}

// The claim under test is that the simulation advances the same number of
// fixed ticks per second of wall time whatever the display is doing. The
// leftover sub-step remainder differs between runs, so the position agrees to
// within one tick of movement (~0.23 m at sprint speed) and no closer.
test('the same simulated time runs the same number of ticks at 30 and 144 fps', () => {
  const slow = runFor(2, 30)
  const fast = runFor(2, 144)
  assert.ok(Math.abs(slow.ticks - fast.ticks) <= 1, `${slow.ticks} vs ${fast.ticks} ticks`)
  const drift = Math.hypot(slow.x - fast.x, slow.z - fast.z)
  assert.ok(drift < 0.5, `drifted ${drift.toFixed(4)} m between 30 and 144 fps`)
})

test('the same simulated time runs the same number of ticks at 20 and 240 fps', () => {
  const slow = runFor(3, 20)
  const fast = runFor(3, 240)
  assert.ok(Math.abs(slow.ticks - fast.ticks) <= 1, `${slow.ticks} vs ${fast.ticks} ticks`)
  const drift = Math.hypot(slow.x - fast.x, slow.z - fast.z)
  assert.ok(drift < 0.5, `drifted ${drift.toFixed(4)} m between 20 and 240 fps`)
})

test('a hitch does not launch the player', () => {
  // One frame of two seconds must not become two seconds of movement: the
  // clock clamps the delta and the step count.
  const core = new TsCore()
  const clock = new FixedStepClock(60)
  const buf = new Float32Array(STATE_LEN)
  clock.advance(0)
  const steps = clock.advance(2000)
  for (let i = 0; i < steps; i++) core.tick(INPUT.FORWARD, 0, FIXED_DT)
  core.read(buf)
  const travelled = Math.hypot(buf[SX], buf[SZ])
  assert.ok(travelled < 12, `a 2 s hitch moved the player ${travelled.toFixed(2)} m`)
  assert.ok(steps <= 5, `${steps} steps from one frame`)
})

test('no input means no drift', () => {
  const a = runFor(2, 30)
  const core = new TsCore()
  const buf = new Float32Array(STATE_LEN)
  for (let i = 0; i < 120; i++) core.tick(0, 0, FIXED_DT)
  core.read(buf)
  assert.ok(Math.abs(buf[SX]) < 0.01 && Math.abs(buf[SZ]) < 0.01, 'standing still moved the player')
  assert.ok(a.ticks >= 0)
})

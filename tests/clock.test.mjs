import test from 'node:test'
import assert from 'node:assert/strict'
import { FixedStepClock } from '../.test-build/core/clock.js'

test('a frame shorter than a step yields no steps', () => {
  const clock = new FixedStepClock()
  assert.equal(clock.advance(4), 0, '4 ms should not fill a 16.6 ms step')
})

test('a frame of one step yields exactly one', () => {
  const clock = new FixedStepClock()
  clock.advance(0) // prime the clock
  assert.equal(clock.advance(17), 1)
})

test('a long frame is clamped, not replayed in full', () => {
  const clock = new FixedStepClock()
  clock.advance(0)
  // A five-second stall must not become three hundred physics steps.
  const steps = clock.advance(5000)
  assert.ok(steps > 0 && steps <= 16, `${steps} steps`)
})

test('the remainder is carried, not dropped', () => {
  const clock = new FixedStepClock()
  clock.advance(0)
  let total = 0
  // Timestamps must advance: passing the same `now` twice is a zero-length frame.
  for (let i = 1; i <= 6; i++) total += clock.advance(i * 10) // 60 ms of frames
  assert.ok(total >= 3 && total <= 4, `${total} steps from 60 ms`)
})

test('alpha stays in the unit interval', () => {
  const clock = new FixedStepClock()
  clock.advance(0)
  for (const t of [3, 9, 15, 33, 100, 1000]) {
    clock.advance(t)
    assert.ok(clock.alpha >= 0 && clock.alpha < 1.01, `alpha ${clock.alpha}`)
  }
})

test('reset forgets the accumulated time', () => {
  const clock = new FixedStepClock()
  clock.advance(0)
  clock.advance(500)
  clock.reset()
  assert.equal(clock.advance(5), 0)
})

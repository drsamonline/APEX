import test from 'node:test'
import assert from 'node:assert/strict'
import { Brain, NPC_STATE, INTENT } from '../.test-build/ai/brain.js'

const run = (brain, ticks, fn) => {
  let last = 0
  for (let i = 0; i < ticks; i++) last = fn(i)
  return last
}

test('an NPC with nothing in sight does not attack', () => {
  const brain = new Brain(1234)
  const intent = run(brain, 120, () => brain.tick(200, 0, 0, 1 / 60))
  assert.equal(intent & INTENT.ATTACK, 0)
  assert.notEqual(brain.state, NPC_STATE.ATTACK)
})

test('an alerted NPC at arm’s length attacks', () => {
  const brain = new Brain(99)
  const intent = run(brain, 60, () => brain.tick(2.0, 0, 1, 1 / 60))
  assert.ok(intent & INTENT.ATTACK, 'attack intent expected')
  assert.equal(brain.state, NPC_STATE.ATTACK)
})

test('a fast, loud player makes it flee', () => {
  const brain = new Brain(7)
  const intent = run(brain, 90, () => brain.tick(5.0, 14, 1, 1 / 60))
  assert.ok(intent & INTENT.RETREAT, 'retreat intent expected')
})

test('alert decays when the player leaves', () => {
  const brain = new Brain(5)
  run(brain, 60, () => brain.tick(3.0, 0, 1, 1 / 60))
  const high = brain.alert
  run(brain, 240, () => brain.tick(300, 0, 0, 1 / 60))
  assert.ok(brain.alert < high, `alert ${brain.alert} did not decay from ${high}`)
})

test('the same seed and inputs give the same state', () => {
  const a = new Brain(42)
  const b = new Brain(42)
  for (let i = 0; i < 200; i++) {
    a.tick(20, 2, 0.3, 1 / 60)
    b.tick(20, 2, 0.3, 1 / 60)
  }
  assert.equal(a.state, b.state)
  assert.equal(a.alert.toFixed(6), b.alert.toFixed(6))
})

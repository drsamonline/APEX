import test from 'node:test'
import assert from 'node:assert/strict'
import { MissionRuntime } from '../.test-build/content/missions.js'

const at = (x, z) => ({ x, y: 20, z })

test('walking into the radius completes the first mission', () => {
  const m = new MissionRuntime({ x: 0, z: 0 })
  const first = m.state.active
  assert.ok(first, 'a mission is active at boot')

  // Far away: no progress beyond zero, still active.
  m.update({ player: at(500, 500), alerted: 0, defeated: 0, dt: 0.016 })
  assert.equal(m.state.active?.id, first.id)

  // On the marker.
  const objective = m.objective(at(0, 0))
  m.update({ player: at(objective.x, objective.z), alerted: 0, defeated: 0, dt: 0.016 })
  assert.ok(m.state.completed.includes(first.id), 'mission completed')
  assert.ok(m.state.xp > 0, 'experience granted')
})

test('completing a mission unlocks an ability', () => {
  const m = new MissionRuntime({ x: 0, z: 0 })
  const first = m.state.active
  const objective = m.objective(at(0, 0))
  m.update({ player: at(objective.x, objective.z), alerted: 0, defeated: 0, dt: 0.016 })
  assert.ok(m.state.unlocked.length > 0)
  assert.ok(first.reward.unlock, 'the first mission names an unlock')
})

test('restore replays a saved run', () => {
  const m = new MissionRuntime({ x: 0, z: 0 })
  const first = m.state.active
  m.restore({ completed: [first.id], xp: 120, unlocked: ['cryo-field'] })
  assert.deepEqual(m.state.completed, [first.id])
  assert.equal(m.state.xp, 120)
  assert.notEqual(m.state.active?.id, first.id, 'advanced past the finished mission')
})

test('restore ignores mission ids that do not exist', () => {
  const m = new MissionRuntime({ x: 0, z: 0 })
  m.restore({ completed: ['not-a-mission'], xp: 5, unlocked: [] })
  assert.deepEqual(m.state.completed, [])
})

test('reset returns to the first mission', () => {
  const m = new MissionRuntime({ x: 0, z: 0 })
  const first = m.state.active
  const objective = m.objective(at(0, 0))
  m.update({ player: at(objective.x, objective.z), alerted: 0, defeated: 0, dt: 0.016 })
  m.reset()
  assert.equal(m.state.active?.id, first.id)
  assert.equal(m.state.xp, 0)
  assert.deepEqual(m.state.completed, [])
})

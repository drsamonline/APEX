import test from 'node:test'
import assert from 'node:assert/strict'
import { coerce, emptySave, DEFAULT_SETTINGS, SAVE_VERSION } from '../.test-build/core/save.js'

const spawn = { x: 1, y: 24, z: 2 }

test('garbage in produces a valid save', () => {
  for (const raw of [null, undefined, 42, 'nope', [], { player: 'x' }]) {
    const save = coerce(raw, 7, spawn)
    assert.equal(save.version, SAVE_VERSION)
    assert.equal(save.world.seed, 7)
    assert.ok(Number.isFinite(save.player.x))
    assert.ok(Number.isFinite(save.health))
  }
})

test('a save from another seed keeps settings and drops position', () => {
  const other = emptySave(999, { x: 500, y: 3, z: 500 })
  other.settings.volume = 0.9
  const save = coerce(other, 7, spawn)
  assert.equal(save.player.x, spawn.x)
  assert.equal(save.settings.volume, 0.9)
  assert.equal(save.world.seed, 999)
})

test('numbers are clamped and strings filtered', () => {
  const save = coerce(
    {
      world: { seed: 7 },
      player: { pitch: 99, yaw: 'x' },
      settings: { volume: 12, sensitivity: -3, muted: 'yes' },
      progress: { completed: ['a', 5, null, 'b'], xp: -50, unlocked: ['x'] },
      health: 400
    },
    7,
    spawn
  )
  assert.ok(save.player.pitch <= 1.5)
  assert.equal(save.settings.volume, 1)
  assert.ok(save.settings.sensitivity >= 0.2)
  assert.equal(save.settings.muted, false)
  assert.deepEqual(save.progress.completed, ['a', 'b'])
  assert.equal(save.progress.xp, 0)
  assert.equal(save.health, 100)
})

test('a v1 save loads as a fresh run', () => {
  const v1 = {
    version: 1,
    world: { seed: 7 },
    player: { x: 5, y: 6, z: 7, yaw: 0, pitch: 0 },
    settings: DEFAULT_SETTINGS,
    stats: { distance: 10, maxAltitude: 6, seconds: 3 }
  }
  const save = coerce(v1, 7, spawn)
  assert.deepEqual(save.progress.completed, [])
  assert.equal(save.progress.xp, 0)
  assert.equal(save.player.x, 5, 'position survives a v1 load')
  assert.equal(save.sky.weather, 'clear')
})

test('emptySave starts at the spawn with full health', () => {
  const save = emptySave(7, spawn)
  assert.equal(save.health, 100)
  assert.deepEqual(save.progress.completed, [])
  assert.equal(save.player.x, spawn.x)
})

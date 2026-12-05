import test from 'node:test'
import assert from 'node:assert/strict'
import { coerce, emptySave, DEFAULT_SETTINGS, SAVE_VERSION, SaveSystem } from '../.test-build/core/save.js'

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

test('a save from a newer build is refused, not half-loaded', () => {
  // The skill's check: a newer save carries fields this build does not
  // understand. Loading it half-way is worse than refusing it — the player
  // keeps their progress if they go back to the newer build.
  const store = new Map()
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
  }

  const newer = { ...emptySave(7, spawn), version: SAVE_VERSION + 1 }
  store.set('apex.save', JSON.stringify(newer))
  const refused = SaveSystem.read(7, spawn)
  assert.equal(refused, null, 'a newer save must not load')
  assert.equal(SaveSystem.lastLoadTooNew, true, 'and the caller must be told why')

  const current = emptySave(7, spawn)
  current.health = 55
  store.set('apex.save', JSON.stringify(current))
  const loaded = SaveSystem.read(7, spawn)
  assert.ok(loaded, 'a current save must load')
  assert.equal(loaded.health, 55)
  assert.equal(SaveSystem.lastLoadTooNew, false)

  delete globalThis.localStorage
})

test('random garbage never produces an invalid save', () => {
  // Fuzz: 200 payloads of the wrong shape. None may throw, none may yield a
  // non-finite number or an out-of-range value.
  const rnd = (n) => Math.floor(Math.random() * n)
  const junk = () => {
    const pool = [null, undefined, 0, -1, 1e308, NaN, Infinity, '', 'x', [], {}, true, false]
    const pick = () => pool[rnd(pool.length)]
    return {
      version: pick(),
      player: { x: pick(), y: pick(), z: pick(), yaw: pick(), pitch: pick() },
      world: { seed: pick(), originX: pick(), originZ: pick() },
      settings: { volume: pick(), muted: pick(), sensitivity: pick(), invertY: pick() },
      stats: { distance: pick(), maxAltitude: pick(), seconds: pick() },
      progress: { completed: pick(), xp: pick(), unlocked: pick() },
      sky: { time: pick(), weather: pick() },
      health: pick()
    }
  }
  for (let i = 0; i < 200; i++) {
    const save = coerce(junk(), 7, spawn)
    for (const value of [save.player.x, save.player.y, save.player.z, save.player.yaw, save.player.pitch,
      save.settings.volume, save.settings.sensitivity, save.stats.distance, save.stats.seconds,
      save.progress.xp, save.sky.time, save.health]) {
      assert.ok(Number.isFinite(value), `non-finite value in fuzz round ${i}`)
    }
    assert.ok(save.health >= 0 && save.health <= 100, `health ${save.health}`)
    assert.ok(save.sky.time >= 0 && save.sky.time <= 1, `time ${save.sky.time}`)
    assert.ok(Array.isArray(save.progress.completed), 'completed is not an array')
  }
})

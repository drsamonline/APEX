import test from 'node:test'
import assert from 'node:assert/strict'
import { PowerRuntime } from '../.test-build/vfx/powers.js'
import { ABILITIES } from '../.test-build/vfx/abilities.js'
import { Sfx } from '../.test-build/audio/sfx.js'

// The runtime talks to the particle pool, the physics worker and the audio
// engine. None of them are the thing under test, so they are counted, not run.
const makeRig = () => {
  const calls = { bursts: [], impulses: [] }
  const particles = {
    burst: (opts) => calls.bursts.push(opts),
    ring: () => {},
    trail: () => {}
  }
  const physics = {
    impulse: (payload) => calls.impulses.push(payload),
    ready: true,
    state: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }
  }
  const sfx = new Sfx()
  sfx.init()
  const runtime = new PowerRuntime(particles, physics, sfx, 500)
  return { runtime, calls }
}

const aim = {
  origin: { x: 0, y: 2, z: 0 },
  direction: { x: 0, y: 0, z: -1 }
}

test('the first cast succeeds and spends energy', () => {
  const { runtime, calls } = makeRig()
  const before = runtime.state.energy
  const result = runtime.cast(aim)
  assert.ok(result.ability, `refused: ${result.reason}`)
  assert.ok(runtime.state.energy < before, `${before} → ${runtime.state.energy}`)
  assert.equal(calls.impulses.length, 1, 'the world should be told once')
})

test('a second cast is refused while the cooldown runs', () => {
  const { runtime } = makeRig()
  runtime.cast(aim)
  const again = runtime.cast(aim)
  assert.equal(again.ability, null)
  assert.equal(again.reason, 'cooldown')
})

test('the cooldown expires with time', () => {
  const { runtime } = makeRig()
  runtime.cast(aim)
  runtime.update(5) // longer than any cooldown in the table
  const again = runtime.cast(aim)
  assert.ok(again.ability, `still refused: ${again.reason}`)
})

test('selecting a locked ability does nothing', () => {
  // You cannot equip what you have not earned: select() refuses and leaves the
  // current ability in hand.
  const { runtime } = makeRig()
  const before = runtime.state.selected
  const lockedIndex = ABILITIES.findIndex((a) => a.id !== 'kinetic-blast')
  runtime.select(lockedIndex)
  assert.equal(runtime.state.selected, before)
})

test('a cast aimed at a locked ability is refused and costs nothing', () => {
  const { runtime } = makeRig()
  // Force the state past select(), which is the defensive path in cast().
  runtime.state.selected = ABILITIES.findIndex((a) => a.id !== 'kinetic-blast')
  const result = runtime.cast(aim)
  assert.equal(result.reason, 'locked')
  assert.equal(runtime.state.energy, 100, 'a refusal costs nothing')
})

test('cycle skips what is locked', () => {
  const { runtime } = makeRig()
  runtime.cycle(1)
  assert.equal(runtime.state.selected, 0, 'only one ability is unlocked at boot')
  runtime.unlock(ABILITIES[1].id)
  runtime.cycle(1)
  assert.equal(runtime.state.selected, 1)
})

test('unlocking lets it fire', () => {
  const { runtime } = makeRig()
  const target = ABILITIES.find((a) => a.id !== 'kinetic-blast')
  runtime.unlock(target.id)
  runtime.select(ABILITIES.indexOf(target))
  assert.ok(runtime.cast(aim).ability, 'should cast once unlocked')
})

test('energy regenerates but never past the cap', () => {
  const { runtime } = makeRig()
  runtime.cast(aim)
  const spent = runtime.state.energy
  runtime.update(1)
  assert.ok(runtime.state.energy > spent, 'should regen')
  runtime.update(600)
  assert.ok(runtime.state.energy <= 100, `over the cap: ${runtime.state.energy}`)
})

test('an empty pool refuses the cast', () => {
  const { runtime } = makeRig()
  runtime.state.energy = 0
  const result = runtime.cast(aim)
  assert.equal(result.reason, 'energy')
})

test('one cast cannot exceed the particle ceiling', () => {
  const { runtime, calls } = makeRig()
  runtime.cast(aim)
  const burst = calls.bursts[0]
  assert.ok(burst, 'a burst should have been requested')
  assert.ok(burst.count <= 500, `${burst.count} particles against a ceiling of 500`)
})

test('the impact lands in front of the player, not inside them', () => {
  const { runtime, calls } = makeRig()
  runtime.cast(aim)
  const impulse = calls.impulses[0]
  assert.ok(impulse.z < -1, `impact at z ${impulse.z} should be forward`)
  assert.ok(impulse.radius >= 2.5, `radius ${impulse.radius}`)
})

test('resetLocks leaves exactly one ability', () => {
  const { runtime } = makeRig()
  for (const a of ABILITIES) runtime.unlock(a.id)
  assert.equal(runtime.lockedIds.length, 0)
  runtime.resetLocks()
  assert.equal(runtime.lockedIds.length, ABILITIES.length - 1)
})

test('restore re-grants what a save had earned', () => {
  const { runtime } = makeRig()
  const earned = ABILITIES.slice(1, 3).map((a) => a.id)
  runtime.restore(earned)
  assert.equal(runtime.lockedIds.length, ABILITIES.length - 1 - earned.length)
  for (const id of earned) assert.equal(runtime.isLocked(id), false, `${id} should be unlocked`)
})

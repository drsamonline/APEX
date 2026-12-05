import test from 'node:test'
import assert from 'node:assert/strict'
import { MISSIONS } from '../.test-build/content/missions.js'
import { ABILITIES } from '../.test-build/vfx/abilities.js'

/**
 * Soft-lock guard.
 *
 * The level-design skill's check: no objective may require an ability the
 * player cannot have at that point. A mission that grants the very thing its
 * own trigger needs can never be completed.
 */
const STARTING = 'kinetic-blast'

const unlockedAt = (index) => {
  const set = new Set([STARTING])
  for (let i = 0; i < index; i++) {
    const unlock = MISSIONS[i].reward?.unlock
    if (unlock) set.add(unlock)
  }
  return set
}

test('every mission is completable with the abilities available at that point', () => {
  MISSIONS.forEach((mission, index) => {
    const available = unlockedAt(index)
    for (const need of mission.requires ?? []) {
      assert.ok(
        available.has(need),
        `${mission.id} needs ${need}, which is not unlocked until later`
      )
    }
    // The sharpest form: a mission must never grant what its own trigger needs.
    const own = mission.reward?.unlock
    if (own && (mission.requires ?? []).includes(own)) {
      assert.fail(`${mission.id} grants ${own}, which its own trigger requires — soft-lock`)
    }
  })
})

test('every reward names an ability that exists', () => {
  const ids = new Set(ABILITIES.map((a) => a.id))
  for (const mission of MISSIONS) {
    const unlock = mission.reward?.unlock
    if (!unlock) continue
    assert.ok(ids.has(unlock), `${mission.id} rewards unknown ability ${unlock}`)
  }
})

test('the chain grants every ability exactly once', () => {
  const granted = [STARTING, ...MISSIONS.map((m) => m.reward?.unlock).filter(Boolean)]
  assert.equal(new Set(granted).size, granted.length, 'an ability is granted twice')
  assert.equal(granted.length, ABILITIES.length, `${granted.length} grants for ${ABILITIES.length} abilities`)
  for (const ability of ABILITIES) {
    assert.ok(granted.includes(ability.id), `${ability.id} is never granted`)
  }
})

test('every mission has a trigger and a brief', () => {
  for (const mission of MISSIONS) {
    assert.ok(mission.triggers.length > 0, `${mission.id} has no trigger`)
    assert.ok(mission.brief.length > 10, `${mission.id} has no brief`)
    assert.ok(mission.reward.xp > 0, `${mission.id} grants no experience`)
  }
})

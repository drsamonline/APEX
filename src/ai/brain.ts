/**
 * TypeScript mirror of `crates/apex-ai`.
 *
 * Same states, same thresholds, same order of decisions. The browser uses the
 * WASM brain when it is built and this one when it is not — which is the normal
 * state of a clean clone.
 */

export const NPC_STATE = {
  IDLE: 0,
  PATROL: 1,
  INVESTIGATE: 2,
  FLEE: 3,
  ATTACK: 4
} as const

export const INTENT = {
  APPROACH: 1 << 0,
  RETREAT: 1 << 1,
  WANDER: 1 << 2,
  ATTACK: 1 << 3,
  SPRINT: 1 << 4
} as const

const SIGHT_RANGE = 42
const ATTACK_RANGE = 3.2
const FLEE_RANGE = 7.5

class Rng {
  private state: number
  constructor(seed: number) {
    this.state = seed === 0 ? 0x9e3779b9 : seed >>> 0
  }
  next(): number {
    let x = this.state
    x ^= x << 13
    x >>>= 0
    x ^= x >>> 17
    x ^= x << 5
    x >>>= 0
    this.state = x
    return x / 4294967296
  }
}

export class Brain {
  state: number = NPC_STATE.PATROL
  alert = 0
  wander = 0
  private timer = 0
  private rng: Rng

  constructor(seed: number) {
    this.rng = new Rng(seed)
  }

  tick(distance: number, playerSpeed: number, noise: number, dt: number): number {
    this.timer -= dt
    if (this.timer <= 0) {
      this.timer = 0.8 + this.rng.next() * 1.6
      this.wander = (this.rng.next() - 0.5) * 1.2
    }

    const proximity = Math.min(1, Math.max(0, 1 - distance / SIGHT_RANGE))
    const stimulus = Math.max(noise, proximity)
    const target = distance < SIGHT_RANGE ? stimulus : 0
    const rate = target > this.alert ? 4 : 0.35
    this.alert += (target - this.alert) * Math.min(1, rate * dt)

    const threat = this.alert * Math.min(1.4, 0.6 + playerSpeed / 20)

    this.state =
      distance < ATTACK_RANGE
        ? NPC_STATE.ATTACK
        : distance < FLEE_RANGE && threat > 0.75
          ? NPC_STATE.FLEE
          : this.alert > 0.55
            ? NPC_STATE.INVESTIGATE
            : this.alert > 0.15
              ? NPC_STATE.PATROL
              : NPC_STATE.IDLE

    switch (this.state) {
      case NPC_STATE.ATTACK:
        return INTENT.APPROACH | INTENT.ATTACK | INTENT.SPRINT
      case NPC_STATE.FLEE:
        return INTENT.RETREAT | INTENT.SPRINT
      case NPC_STATE.INVESTIGATE:
        return INTENT.APPROACH
      case NPC_STATE.PATROL:
        return INTENT.WANDER
      default:
        return 0
    }
  }
}

/** The world director: how much trouble the player is in, 0..1. */
export class Director {
  tension = 0.15
  spawnRate = 0.35
  private quietTime = 0

  update(speed: number, altitude: number, casts: number, dt: number): number {
    const activity =
      Math.min(1, speed / 26) * 0.5 + Math.min(1, altitude / 180) * 0.25 + Math.min(0.5, casts * 0.2)

    if (activity < 0.08) this.quietTime += dt
    else this.quietTime = 0

    const target = Math.min(1, Math.max(0, activity + Math.min(0.2, this.quietTime * 0.01)))
    this.tension += (target - this.tension) * Math.min(1, dt * 0.5)
    this.spawnRate = 0.25 + this.tension * 1.75
    return this.tension
  }
}

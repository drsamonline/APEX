import { ABILITIES, type Ability } from './abilities'
import type { ParticleSystem } from './particles'
import type { PhysicsClient } from '../physics/client'
import type { Sfx } from '../audio/sfx'

/**
 * Power runtime.
 *
 * An ability is data (see `abilities.ts`); this is the machine that spends it.
 * Every cast does the same three things in the same order — check the cost,
 * ask the physics worker for the world's answer, then spawn the visual — so a
 * new power is a new row in the table, not a new branch here.
 */

export interface CastContext {
  origin: { x: number; y: number; z: number }
  direction: { x: number; y: number; z: number }
}

export interface PowerState {
  selected: number
  energy: number
  maxEnergy: number
  /** Cooldown remaining per ability id, seconds. */
  cooldowns: Record<string, number>
  lastCast: string | null
  casts: number
}

const MAX_ENERGY = 100
const REGEN_PER_SECOND = 14

export class PowerRuntime {
  readonly state: PowerState = {
    selected: 0,
    energy: MAX_ENERGY,
    maxEnergy: MAX_ENERGY,
    cooldowns: {},
    lastCast: null,
    casts: 0
  }

  private particles: ParticleSystem | null
  private physics: PhysicsClient
  private sfx: Sfx
  private maxPerCast: number
  /** Installed by the game so a cast reaches the crowd, not just the crates. */
  onBlast: ((x: number, y: number, z: number, radius: number, strength: number) => void) | null = null

  constructor(particles: ParticleSystem | null, physics: PhysicsClient, sfx: Sfx, maxPerCast = 24_000) {
    this.particles = particles
    this.physics = physics
    this.sfx = sfx
    this.maxPerCast = maxPerCast
    for (const a of ABILITIES) this.state.cooldowns[a.id] = 0
  }

  get abilities(): Ability[] {
    return ABILITIES
  }

  /** Ability ids that are still locked. Kinetic Blast is always available. */
  private locked = new Set(ABILITIES.filter((a) => a.id !== 'kinetic-blast').map((a) => a.id))

  /** Re-grant the abilities a saved run had earned. */
  restore(unlocked: string[]): void {
    this.resetLocks()
    for (const id of unlocked) this.unlock(id)
    const first = ABILITIES.findIndex((a) => !this.locked.has(a.id))
    this.state.selected = first >= 0 ? first : 0
  }

  /** Lock everything but the first ability again. */
  resetLocks(): void {
    this.locked = new Set(ABILITIES.filter((a) => a.id !== 'kinetic-blast').map((a) => a.id))
    this.state.selected = 0
  }

  unlock(id: string): boolean {
    return this.locked.delete(id)
  }

  isLocked(id: string): boolean {
    return this.locked.has(id)
  }

  get lockedIds(): string[] {
    return [...this.locked]
  }

  select(index: number): void {
    if (index < 0 || index >= ABILITIES.length) return
    const ability = ABILITIES[index]
    if (this.locked.has(ability.id)) {
      this.sfx.play('toggle')
      return
    }
    this.state.selected = index
    this.sfx.play('ui')
  }

  /** Step to the next unlocked ability in `delta` direction. */
  cycle(delta: number): void {
    const n = ABILITIES.length
    for (let step = 1; step <= n; step++) {
      const next = ((this.state.selected + delta * step) % n + n) % n
      if (!this.locked.has(ABILITIES[next].id)) {
        this.select(next)
        return
      }
    }
  }

  update(dt: number): void {
    this.state.energy = Math.min(
      this.state.maxEnergy,
      this.state.energy + REGEN_PER_SECOND * dt
    )
    for (const id of Object.keys(this.state.cooldowns)) {
      const left = this.state.cooldowns[id] - dt
      this.state.cooldowns[id] = left > 0 ? left : 0
    }
  }

  /** Returns the ability that fired, or null with a reason. */
  cast(context: CastContext): { ability: Ability | null; reason?: string } {
    const ability = ABILITIES[this.state.selected]
    if (!ability) return { ability: null, reason: 'no ability' }
    if (this.locked.has(ability.id)) return { ability: null, reason: 'locked' }
    if (this.state.cooldowns[ability.id] > 0) return { ability: null, reason: 'cooldown' }
    if (this.state.energy < ability.energyCost) return { ability: null, reason: 'energy' }

    this.state.energy -= ability.energyCost
    this.state.cooldowns[ability.id] = ability.cooldownMs / 1000
    this.state.lastCast = ability.id
    this.state.casts++

    const { origin, direction } = context
    // Where the power lands: a short cast forward along the aim, so a blast
    // hits in front of the player rather than inside them.
    const reach = ability.radius > 0 ? Math.min(6, ability.radius * 0.6) : 6
    const impact = {
      x: origin.x + direction.x * reach,
      y: origin.y + direction.y * reach,
      z: origin.z + direction.z * reach
    }

    // The world's answer, computed off the main thread.
    this.physics.impulse({
      x: impact.x,
      y: impact.y,
      z: impact.z,
      radius: Math.max(2.5, ability.radius),
      strength: ability.impulse,
      up: ability.statusEffect === 'shock' ? 0.85 : 0.35
    })

    this.onBlast?.(impact.x, impact.y, impact.z, Math.max(2.5, ability.radius), ability.impulse)
    this.emit(ability, impact, direction)
    this.sfx.play('boost', null, { gain: 0.8 + ability.visual.intensity * 0.05 })
    return { ability }
  }

  private emit(
    ability: Ability,
    impact: { x: number; y: number; z: number },
    direction: { x: number; y: number; z: number }
  ): void {
    if (!this.particles) return
    const v = ability.visual
    this.particles.burst({
      origin: impact,
      direction,
      count: Math.min(v.particleCount, this.maxPerCast),
      speed: 6 + v.intensity * 1.6,
      spread: 0.9,
      life: 0.75,
      size: 0.12 * (1 + v.trailWidth),
      colour: v.colour,
      gravity: -4
    })
  }
}

/**
 * The ability schema and the runtime that casts from it. Batch 4, delivered.
 *
 * The schema is written now because every later system reads from it: the sim
 * core, the particle system, the physics query pipeline and the UI all consume
 * one ability definition. Visual parameters live here too, so a designer can
 * retune a power without touching shader code.
 *
 * Particle backend note: the Blueprint named `@interverse/three-particles`,
 * which ships no licence file. Until that is resolved this project uses a
 * TSL-authored GPU particle emitter of its own (Batch 4) rather than take an
 * unlicensed dependency. See docs/REPOS.md.
 */

export const PHASE = 4

export type StatusEffect = 'burn' | 'freeze' | 'shock' | 'slow' | 'none'

export interface AbilityVisual {
  colour: [number, number, number]
  /** HDR multiplier — values above 1 bloom under ACES. */
  intensity: number
  noiseScale: number
  particleCount: number
  trailWidth: number
}

export interface Ability {
  id: string
  name: string
  /** One line, in the player's words, not the system's. */
  description: string
  /** Fits in a 78 px slot. */
  short: string
  cooldownMs: number
  energyCost: number
  castTimeMs: number
  /** Radius in metres; 0 for a single-target ray. */
  radius: number
  /** Impulse applied to dynamic bodies at the impact point. */
  impulse: number
  statusEffect: StatusEffect
  visual: AbilityVisual
}

export const ABILITIES: Ability[] = [
  {
    id: 'kinetic-blast',
    name: 'Kinetic Blast',
    short: 'Blast',
    description: 'A tight cone of force. Shoves crates and staggers people.',
    cooldownMs: 900,
    energyCost: 12,
    castTimeMs: 120,
    radius: 3.5,
    impulse: 4200,
    statusEffect: 'none',
    visual: { colour: [0.35, 0.85, 1.0], intensity: 6.5, noiseScale: 2.2, particleCount: 60000, trailWidth: 0.4 }
  },
  {
    id: 'cryo-field',
    name: 'Cryo Field',
    short: 'Cryo',
    description: 'Frosts the ground around you and slows anything standing in it.',
    cooldownMs: 4500,
    energyCost: 30,
    castTimeMs: 300,
    radius: 9,
    impulse: 600,
    statusEffect: 'freeze',
    visual: { colour: [0.55, 0.85, 1.0], intensity: 4.0, noiseScale: 1.4, particleCount: 45000, trailWidth: 0.8 }
  },
  {
    id: 'shockwave',
    name: 'Shockwave',
    short: 'Shock',
    description: 'A ring of pressure. Throws everything in radius outward.',
    cooldownMs: 6000,
    energyCost: 40,
    castTimeMs: 420,
    radius: 14,
    impulse: 9000,
    statusEffect: 'shock',
    visual: { colour: [1.0, 0.72, 0.32], intensity: 7.5, noiseScale: 3.0, particleCount: 80000, trailWidth: 1.2 }
  },
  {
    id: 'telekinesis',
    name: 'Telekinesis',
    short: 'Tele',
    description: 'Pulls a single target towards you and holds it there.',
    cooldownMs: 400,
    energyCost: 6,
    castTimeMs: 0,
    radius: 22,
    impulse: 2400,
    statusEffect: 'slow',
    visual: { colour: [0.72, 0.55, 1.0], intensity: 3.2, noiseScale: 1.0, particleCount: 12000, trailWidth: 0.2 }
  },
  {
    id: 'flight-burst',
    name: 'Flight Burst',
    short: 'Burst',
    description: 'A downward blast that launches you — usable in the air.',
    cooldownMs: 2500,
    energyCost: 18,
    castTimeMs: 60,
    radius: 2,
    impulse: 5200,
    statusEffect: 'none',
    visual: { colour: [0.45, 1.0, 0.8], intensity: 5.0, noiseScale: 1.8, particleCount: 30000, trailWidth: 0.6 }
  }
]

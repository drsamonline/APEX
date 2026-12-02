/**
 * Batch 7 — data-driven missions and world events. STUB.
 *
 * Missions are data, not scripts: the runtime only knows how to satisfy
 * predicates and spawn the referenced entities. That keeps content authoring
 * out of the build step and lets the director assemble missions at runtime.
 */

export const PHASE = 7

export type TriggerKind = 'enter-radius' | 'defeat-count' | 'survive-seconds' | 'reach-location'

export interface Trigger {
  kind: TriggerKind
  x?: number
  z?: number
  radius?: number
  count?: number
  seconds?: number
}

export interface Mission {
  id: string
  title: string
  brief: string
  triggers: Trigger[]
  reward: { xp: number; unlock?: string }
}

export const MISSIONS: Mission[] = [
  {
    id: 'first-contact',
    title: 'First Contact',
    brief: 'A gang is shaking down the market. Reach the square before they finish.',
    triggers: [{ kind: 'enter-radius', x: 40, z: -30, radius: 12 }],
    reward: { xp: 120 }
  },
  {
    id: 'hold-the-line',
    title: 'Hold the Line',
    brief: 'Survive the response team for ninety seconds.',
    triggers: [{ kind: 'survive-seconds', seconds: 90 }],
    reward: { xp: 260, unlock: 'shockwave' }
  }
]

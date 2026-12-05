/**
 * Missions.
 *
 * Data, not scripts: a mission is a list of triggers and the runtime only knows
 * how to evaluate them. Adding content is adding a row, and the director can
 * assemble missions at runtime without a build step.
 */

export type TriggerKind = 'enter-radius' | 'survive-seconds' | 'reach-altitude' | 'alert-npcs' | 'defeat-count'

export interface Trigger {
  kind: TriggerKind
  x?: number
  z?: number
  radius?: number
  seconds?: number
  altitude?: number
  count?: number
}

export interface Mission {
  id: string
  title: string
  brief: string
  triggers: Trigger[]
  /**
   * Abilities the trigger assumes the player already has.
   *
   * The soft-lock guard: a mission whose trigger needs an ability that is only
   * granted *by* completing it can never be finished. Listing the assumption
   * makes it checkable instead of remembered.
   */
  requires?: string[]
  reward: { xp: number; unlock?: string }
}

export const MISSIONS: Mission[] = [
  {
    id: 'first-contact',
    title: 'First Contact',
    brief: 'Walk into the settlement and see who notices.',
    // Coordinates are offsets from the spawn, not world positions: the spawn is
    // chosen by a terrain search, so a hard-coded world position would point at
    // ground the player may never be near.
    triggers: [{ kind: 'enter-radius', x: 0, z: -38, radius: 16 }],
    reward: { xp: 120, unlock: 'cryo-field' }
  },
  {
    id: 'hold-the-line',
    title: 'Hold the Line',
    brief: 'Stay among them for forty seconds without leaving.',
    triggers: [{ kind: 'survive-seconds', seconds: 40 }],
    reward: { xp: 260, unlock: 'shockwave' }
  },
  {
    id: 'skyline',
    title: 'Above It All',
    brief: 'Reach one hundred and twenty metres under your own power.',
    triggers: [{ kind: 'reach-altitude', altitude: 120 }],
    reward: { xp: 300, unlock: 'flight-burst' }
  },
  {
    id: 'clear-the-square',
    title: 'Clear the Square',
    brief: 'Knock out three of them. They get back up, so be quick.',
    triggers: [{ kind: 'defeat-count', count: 3 }],
    requires: ['kinetic-blast'],
    reward: { xp: 380, unlock: 'telekinesis' }
  },
  {
    id: 'draw-them-out',
    title: 'Draw Them Out',
    brief: 'Get six of them looking for you at once.',
    triggers: [{ kind: 'alert-npcs', count: 6 }],
    requires: ['kinetic-blast'],
    reward: { xp: 420 }
  }
]

export interface MissionRuntimeState {
  index: number
  progress: number
  completed: string[]
  active: Mission | null
  /** Total experience earned. */
  xp: number
  /** Ability ids earned so far. */
  unlocked: string[]
}

/** Where the active objective is, and how far away, for the HUD. */
export interface Objective {
  title: string
  /** The trigger kind, so callers can branch without matching on a title. */
  kind: string | null
  hint: string
  distance: number | null
  progress: number
  /** World position of the marker, when the objective has one. */
  x: number | null
  z: number | null
}

export interface MissionContext {
  player: { x: number; y: number; z: number }
  alerted: number
  defeated: number
  dt: number
}

export class MissionRuntime {
  /** Spawn point that trigger coordinates are measured from. */
  private origin: { x: number; z: number }

  constructor(origin: { x: number; z: number } = { x: 0, z: 0 }) {
    this.origin = origin
  }

  readonly state: MissionRuntimeState = {
    index: 0,
    progress: 0,
    completed: [],
    active: MISSIONS[0] ?? null,
    xp: 0,
    unlocked: []
  }

  private elapsed = 0
  /** Called when a mission completes, for the HUD and the audio sting. */
  onComplete: ((mission: Mission) => void) | null = null

  update(context: MissionContext): void {
    const mission = this.state.active
    if (!mission) return

    this.elapsed += context.dt
    const trigger = mission.triggers[0]
    if (!trigger) return

    switch (trigger.kind) {
      case 'enter-radius': {
        const dx = context.player.x - (this.origin.x + (trigger.x ?? 0))
        const dz = context.player.z - (this.origin.z + (trigger.z ?? 0))
        const distance = Math.hypot(dx, dz)
        this.state.progress = Math.max(0, Math.min(1, 1 - distance / (trigger.radius ?? 45)))
        if (distance <= (trigger.radius ?? 45)) this.complete(mission)
        break
      }
      case 'survive-seconds': {
        const needed = trigger.seconds ?? 30
        this.state.progress = Math.min(1, this.elapsed / needed)
        if (this.elapsed >= needed) this.complete(mission)
        break
      }
      case 'reach-altitude': {
        const target = trigger.altitude ?? 100
        this.state.progress = Math.min(1, Math.max(0, context.player.y / target))
        if (context.player.y >= target) this.complete(mission)
        break
      }
      case 'defeat-count': {
        const needed = trigger.count ?? 3
        this.state.progress = Math.min(1, context.defeated / needed)
        if (context.defeated >= needed) this.complete(mission)
        break
      }
      case 'alert-npcs': {
        const needed = trigger.count ?? 5
        this.state.progress = Math.min(1, context.alerted / needed)
        if (context.alerted >= needed) this.complete(mission)
        break
      }
    }
  }

  /** Replay a saved run: finished missions, experience, abilities. */
  restore(progress: { completed: string[]; xp: number; unlocked: string[] }): void {
    this.state.completed.length = 0
    this.state.completed.push(...progress.completed.filter((id) => MISSIONS.some((m) => m.id === id)))
    this.state.xp = progress.xp
    this.state.unlocked.length = 0
    this.state.unlocked.push(...progress.unlocked)
    this.state.index = this.state.completed.length
    this.state.progress = 0
    this.state.active = MISSIONS[this.state.index] ?? null
  }

  /** Back to the first mission with nothing earned. */
  reset(): void {
    this.state.index = 0
    this.state.progress = 0
    this.state.completed.length = 0
    this.state.unlocked.length = 0
    this.state.xp = 0
    this.state.active = MISSIONS[0] ?? null
  }

  /** The current objective, with a distance if it has a place. */
  objective(player: { x: number; z: number }): Objective | null {
    const mission = this.state.active
    if (!mission) return null
    const trigger = mission.triggers[0]
    let distance: number | null = null
    let x: number | null = null
    let z: number | null = null
    if (trigger && trigger.kind === 'enter-radius') {
      x = this.origin.x + (trigger.x ?? 0)
      z = this.origin.z + (trigger.z ?? 0)
      distance = Math.hypot(player.x - x, player.z - z)
    }
    return {
      title: mission.title,
      kind: trigger?.kind ?? null,
      hint: mission.brief,
      distance,
      progress: this.state.progress,
      x,
      z
    }
  }

  private complete(mission: Mission): void {
    if (!this.state.completed.includes(mission.id)) {
      this.state.completed.push(mission.id)
      this.state.xp += mission.reward.xp
      if (mission.reward.unlock && !this.state.unlocked.includes(mission.reward.unlock)) {
        this.state.unlocked.push(mission.reward.unlock)
      }
      this.onComplete?.(mission)
    }
    this.state.index = Math.min(MISSIONS.length, this.state.index + 1)
    this.state.progress = 0
    this.elapsed = 0
    this.state.active = MISSIONS[this.state.index] ?? null
  }

  get remaining(): number {
    return MISSIONS.length - this.state.completed.length
  }
}

import { STATE } from '../sim/types'
import type { Sfx } from './sfx'

/**
 * Turns simulation state into sound.
 *
 * Kept out of the frame loop so the loop stays readable, and kept pure-ish so
 * every decision here is one line: distance walked, an edge on the jump bit, a
 * change of bed when flight starts.
 */
export class AudioDirector {
  private sfx: Sfx
  private stepAccumulator = 0
  private wasGrounded = false
  private wasFlying = false
  private bed: string | null = null

  constructor(sfx: Sfx) {
    this.sfx = sfx
  }

  start(): void {
    this.sfx.init()
    this.sfx.startDrone()
    this.sfx.startBed('wind', 0.7)
    this.bed = 'wind'
  }

  toggle(): boolean {
    const muted = this.sfx.toggleMuted()
    this.sfx.play('toggle')
    return muted
  }

  update(
    dt: number,
    pos: { x: number; y: number; z: number },
    vel: { x: number; y: number; z: number },
    bits: number,
    yaw: number
  ): void {
    this.sfx.setListener(pos.x, pos.z, yaw)
    this.sfx.updateBed()

    const grounded = (bits & STATE.GROUNDED) !== 0
    const flying = (bits & STATE.FLYING) !== 0
    const speed = Math.hypot(vel.x, vel.z)

    // Footsteps are distance-driven, not time-driven: at a sprint you hear more
    // of them per second, which is what sells speed without changing the sound.
    if (grounded && !flying && speed > 0.6) {
      this.stepAccumulator += speed * dt
      if (this.stepAccumulator > 2.1) {
        this.stepAccumulator = 0
        this.sfx.play('step', null, { gain: Math.min(1.6, 0.5 + speed / 8) })
      }
    } else {
      this.stepAccumulator = 1.6
    }

    if ((bits & STATE.JUMPED) !== 0) this.sfx.play('jump')

    if (grounded && !this.wasGrounded && vel.y <= 0) {
      const impact = Math.min(1, Math.abs(vel.y) / 18)
      this.sfx.play('land', null, { gain: 0.4 + impact })
    }
    this.wasGrounded = grounded

    // Flight swaps the bed and drives the pad, so altitude and speed are audible.
    if (flying !== this.wasFlying) {
      this.wasFlying = flying
      if (flying) {
        this.sfx.play('boost')
        this.sfx.startBed('gale', 0.9)
        this.bed = 'gale'
      } else {
        this.sfx.startBed('wind', 0.7)
        this.bed = 'wind'
      }
    }
    if (flying) this.sfx.setTension(Math.min(1, speed / 26))
    else this.sfx.setTension(Math.min(1, Math.max(0, pos.y - 60) / 140))

    if (!grounded && !flying && speed > 14) this.sfx.play('whoosh', null, { gain: 0.5 })
  }

  get currentBed(): string | null {
    return this.bed
  }
}

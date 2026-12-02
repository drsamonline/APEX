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
  private weather: string = 'clear'
  private bedLevel = 0.7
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
    this.applyBed('wind', 0.7)
  }

  /** The game tells the director what the sky is doing. */
  setWeather(kind: string): void {
    this.weather = kind
    this.refreshBed()
  }

  /**
   * The bed is a function of the world, not a constant per scene: rain is rain,
   * a storm is rain with a gale under it, snow is wind through a heavy filter,
   * and wind gets louder the higher you are because there is less in the way.
   */
  private refreshBed(altitude = 0): void {
    const windLevel = 0.55 + Math.min(1, Math.max(0, altitude / 140)) * 0.75

    let kind = 'wind'
    let level = windLevel
    switch (this.weather) {
      case 'storm':
        kind = 'rain'
        level = 1.0
        break
      case 'rain':
        kind = 'rain'
        level = 0.8
        break
      case 'snow':
        kind = 'snow'
        level = 0.7
        break
      case 'overcast':
        kind = 'wind'
        level = windLevel * 0.75
        break
      default:
        kind = 'wind'
        level = windLevel
    }

    if (kind !== this.bed) this.applyBed(kind, level)
    else if (Math.abs(level - this.bedLevel) > 0.05) {
      this.bedLevel = level
      this.sfx.setBedLevel(level)
    }
  }

  private applyBed(kind: string, level: number): void {
    this.sfx.startBed(kind, level)
    this.bed = kind
    this.bedLevel = level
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

    // Altitude and flight both move the bed; refreshBed decides what it should
    // be, so flight in a storm still sounds like a storm.
    if (flying !== this.wasFlying) {
      this.wasFlying = flying
      if (flying) this.sfx.play('boost')
    }
    this.refreshBed(flying ? Math.max(pos.y, 40) : pos.y)
    if (flying) this.sfx.setTension(Math.min(1, speed / 26))
    else this.sfx.setTension(Math.min(1, Math.max(0, pos.y - 60) / 140))

    if (!grounded && !flying && speed > 14) this.sfx.play('whoosh', null, { gain: 0.5 })
  }

  get currentBed(): string | null {
    return this.bed
  }
}

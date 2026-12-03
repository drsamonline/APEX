import { INPUT, STATE, STATE_LEN, type SimCore } from './types'

/**
 * TypeScript mirror of `crates/apex-core/src/lib.rs`.
 *
 * This is the *fallback* core. It exists so the project runs from a clean clone
 * with no Rust toolchain, and so the WASM path has a reference to be checked
 * against. Keep the constants and the operation order identical to the Rust.
 */

const GRAVITY = -24.0
const TERMINAL_VELOCITY = -60.0
const WALK_SPEED = 6.0
const SPRINT_SPEED = 11.0
const FLY_SPEED = 26.0
const GROUND_ACCEL = 70.0
const AIR_ACCEL = 14.0
const FLY_ACCEL = 26.0
const JUMP_VELOCITY = 8.4

/** Mirrors Rust `move_toward` exactly, including the `<=` boundary. */
function moveToward(current: number, target: number, maxDelta: number): number {
  const d = target - current
  if (Math.abs(d) <= maxDelta) return target
  return d > 0 ? current + maxDelta : current - maxDelta
}

export class TsCore implements SimCore {
  readonly backend = 'ts' as const

  px = 0
  py = 6
  pz = 0
  vx = 0
  vy = 0
  vz = 0
  yaw = 0
  pitch = 0
  grounded = false
  flying = false
  sprinting = false
  jumped = false
  frame = 0
  /** Seconds since the player was last grounded — see the Rust core. */
  coyote = 0
  /** Seconds since jump was pressed. */
  jumpBuffer = 0
  private prevJump = false

  tick(input: number, yaw: number, dt: number): void {
    this.yaw = yaw

    const sy = Math.sin(yaw)
    const cy = Math.cos(yaw)
    let fx = 0
    let fz = 0
    if (input & INPUT.FORWARD) {
      fx -= sy
      fz -= cy
    }
    if (input & INPUT.BACK) {
      fx += sy
      fz += cy
    }
    if (input & INPUT.LEFT) {
      fx -= cy
      fz += sy
    }
    if (input & INPUT.RIGHT) {
      fx += cy
      fz -= sy
    }
    const len = Math.hypot(fx, fz)
    if (len > 1e-5) {
      fx /= len
      fz /= len
    }

    this.flying = (input & INPUT.FLY) !== 0
    this.sprinting = (input & INPUT.SPRINT) !== 0

    const maxSpeed = this.flying ? FLY_SPEED : this.sprinting ? SPRINT_SPEED : WALK_SPEED
    const accel = this.flying ? FLY_ACCEL : this.grounded ? GROUND_ACCEL : AIR_ACCEL

    const step = accel * dt
    this.vx = moveToward(this.vx, fx * maxSpeed, step)
    this.vz = moveToward(this.vz, fz * maxSpeed, step)

    this.jumped = false
    if (this.flying) {
      const targetVy =
        input & INPUT.DESCEND ? -FLY_SPEED * 0.6 : input & INPUT.JUMP ? FLY_SPEED * 0.6 : 0
      this.vy = moveToward(this.vy, targetVy, FLY_ACCEL * dt)
    } else {
      this.vy += GRAVITY * dt
      if (this.vy < TERMINAL_VELOCITY) this.vy = TERMINAL_VELOCITY

      // Coyote time and jump buffering — mirrors the Rust core exactly.
      const COYOTE = 0.12
      const BUFFER = 0.14
      const jumpNow = (input & INPUT.JUMP) !== 0
      if (this.grounded) this.coyote = COYOTE
      else this.coyote = Math.max(0, this.coyote - dt)
      if (jumpNow && !this.prevJump) this.jumpBuffer = BUFFER
      else this.jumpBuffer = Math.max(0, this.jumpBuffer - dt)
      this.prevJump = jumpNow

      if (this.jumpBuffer > 0 && this.coyote > 0) {
        this.vy = JUMP_VELOCITY
        this.grounded = false
        this.jumped = true
        this.coyote = 0
        this.jumpBuffer = 0
      }
    }

    this.px += this.vx * dt
    this.py += this.vy * dt
    this.pz += this.vz * dt
    // No hard floor here: the ground is terrain, and only the physics worker
    // knows where it is. Grounding arrives through setGrounded().

    this.frame = (this.frame + 1) >>> 0
  }

  setGrounded(grounded: boolean): void {
    this.grounded = grounded
    if (grounded) {
      this.coyote = 0.12
      if (this.vy < 0) this.vy = 0
    }
  }

  /** Add to velocity. Clamped so a shove cannot launch the player into orbit. */
  push(vx: number, vy: number, vz: number): void {
    this.vx = Math.max(-40, Math.min(40, this.vx + vx))
    this.vy = Math.max(-40, Math.min(40, this.vy + vy))
    this.vz = Math.max(-40, Math.min(40, this.vz + vz))
    this.grounded = false
  }

  /** Restore a full state from an authoritative snapshot. */
  setState(x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    this.px = x
    this.py = y
    this.pz = z
    this.vx = vx
    this.vy = vy
    this.vz = vz
  }

  setPosition(x: number, y: number, z: number): void {
    this.px = x
    this.py = y
    this.pz = z
  }

  stateBits(): number {
    let bits = 0
    if (this.grounded) bits |= STATE.GROUNDED
    if (this.flying) bits |= STATE.FLYING
    if (this.sprinting) bits |= STATE.SPRINTING
    if (this.jumped) bits |= STATE.JUMPED
    return bits
  }

  read(out: Float32Array): Float32Array {
    out[0] = this.px
    out[1] = this.py
    out[2] = this.pz
    out[3] = this.vx
    out[4] = this.vy
    out[5] = this.vz
    out[6] = this.yaw
    out[7] = this.pitch
    out[8] = this.stateBits()
    out[9] = this.frame
    return out.subarray(0, STATE_LEN)
  }

  reset(): void {
    this.px = 0
    this.py = 6
    this.pz = 0
    this.vx = 0
    this.vy = 0
    this.vz = 0
    this.yaw = 0
    this.pitch = 0
    this.grounded = false
    this.flying = false
    this.sprinting = false
    this.jumped = false
    this.frame = 0
    this.coyote = 0
    this.jumpBuffer = 0
    this.prevJump = false
  }

  checksum(): number {
    return (
      this.px * 0.13 +
      this.py * 1.7 +
      this.pz * 0.31 +
      this.vx * 3.1 +
      this.vy * 0.77 +
      this.vz * 5.3 +
      this.frame
    )
  }
}

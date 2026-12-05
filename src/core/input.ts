import { INPUT } from '../sim/types'

/**
 * Keyboard + pointer-lock input. Produces the bitmask the sim core consumes and
 * the yaw/pitch the camera uses. No allocation in the hot path: the mask is a
 * single number rebuilt each frame.
 */
/** Orbit limits, radians. Negative pitch raises the camera, so PITCH_DOWN is
 *  the steepest look-down and PITCH_UP the steepest look-up. */
/** Radial deadzone for the on-screen stick, on the vector length. */
const STICK_DEADZONE = 0.22

const PITCH_DOWN = -1.396 // -80 degrees
const PITCH_UP = 0.785 // +45 degrees

export class InputState {
  yaw = 0
  pitch = -0.12
  /** Set for exactly one tick after the key goes down. */
  private pressedThisTick = 0
  private held = 0
  private keys = new Set<string>()
  /** -1..1 from the on-screen stick; zero on desktop. */
  private touchX = 0
  private touchY = 0
  /**
   * Flight is a mode, not a held key. Holding F to stay airborne is not a thing
   * anyone does; tapping it to switch modes is what every game does.
   */
  private flyLatched = false
  private pointerLocked = false
  readonly element: HTMLElement

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return
    const code = e.code
    if (code === 'Tab') return
    if (code === 'KeyF') {
      this.flyLatched = !this.flyLatched
      this.pressedThisTick |= INPUT.FLY
      return
    }
    this.keys.add(code)
    const bit = keyToBit(code)
    if (bit) this.pressedThisTick |= bit
    if (code === 'Space') e.preventDefault()
  }

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code)
  }

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.pointerLocked) return
    this.yaw -= e.movementX * 0.0022
    this.pitch -= e.movementY * 0.0019
    // Asymmetric on purpose: an orbit may look well down (negative pitch lifts
    // the camera) but only 45 degrees up, or it tips over the player's head.
    this.pitch = Math.min(PITCH_UP, Math.max(PITCH_DOWN, this.pitch))
  }

  private onClick = (): void => {
    if (!this.pointerLocked) void this.element.requestPointerLock?.()
  }

  private onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.element
  }

  private onBlur = (): void => {
    this.keys.clear()
    this.held = 0
  }

  constructor(element: HTMLElement) {
    this.element = element
    window.addEventListener('keydown', this.onKeyDown, { passive: false })
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('mousemove', this.onMouseMove)
    window.addEventListener('blur', this.onBlur)
    element.addEventListener('click', this.onClick)
    document.addEventListener('pointerlockchange', this.onPointerLockChange)
  }

  /** Rebuild the held bitmask and return it. Call once per rendered frame. */
  sample(): number {
    let mask = 0
    for (const code of this.keys) {
      const bit = keyToBit(code)
      if (bit) mask |= bit
    }
    // The stick is analogue and the simulation takes a bitmask, so anything
    // past the deadzone becomes a digital direction. The deadzone is radial,
    // measured on the vector length: a per-axis test clips diagonals (0.3 on
    // each axis is 0.42 of travel) and snaps movement to eight directions.
    const mag = Math.hypot(this.touchX, this.touchY)
    if (mag > STICK_DEADZONE) {
      const nx = this.touchX / mag
      const ny = this.touchY / mag
      const octant = Math.atan2(ny, nx) / (Math.PI / 4)
      const sector = ((Math.round(octant) % 8) + 8) % 8
      if (sector === 0 || sector === 1 || sector === 7) mask |= INPUT.RIGHT
      if (sector >= 1 && sector <= 3) mask |= INPUT.FORWARD
      if (sector >= 3 && sector <= 5) mask |= INPUT.LEFT
      if (sector >= 5 && sector <= 7) mask |= INPUT.BACK
    }
    if (this.flyLatched) mask |= INPUT.FLY
    this.held = mask
    return mask | this.pressedThisTick
  }

  /**
   * Edge read: true only on the frame the key went down.
   *
   * `sample()` returns a held mask, so `bits & DODGE` stays true for as long as
   * the key is down and a discrete action re-fires every time its cooldown
   * expires. Discrete actions read this instead.
   */
  pressed(bit: number): boolean {
    return (this.pressedThisTick & bit) !== 0
  }

  /** Called by the on-screen stick. x is right, y is forward. */
  setTouchMove(x: number, y: number): void {
    this.touchX = x
    this.touchY = y
  }

  /** Called by the touch look surface, in screen pixels. */
  touchLook(dx: number, dy: number): void {
    this.yaw -= dx * 0.005
    this.pitch -= dy * 0.004
    const limit = Math.PI / 2 - 0.05
    this.pitch = Math.max(-limit, Math.min(limit, this.pitch))
  }

  /** Clear one-shot bits — call after the sim has consumed a tick. */
  consumeEdges(): void {
    this.pressedThisTick = 0
  }

  /** True while flight mode is latched on. */
  get flying(): boolean {
    return this.flyLatched
  }

  /** Leave flight mode — used by reset. */
  clearFlight(): void {
    this.flyLatched = false
  }

  get moving(): boolean {
    return (this.held & (INPUT.FORWARD | INPUT.BACK | INPUT.LEFT | INPUT.RIGHT)) !== 0
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('mousemove', this.onMouseMove)
    window.removeEventListener('blur', this.onBlur)
    this.element.removeEventListener('click', this.onClick)
    document.removeEventListener('pointerlockchange', this.onPointerLockChange)
  }
}

function keyToBit(code: string): number {
  switch (code) {
    case 'KeyW':
    case 'ArrowUp':
      return INPUT.FORWARD
    case 'KeyS':
    case 'ArrowDown':
      return INPUT.BACK
    case 'KeyA':
    case 'ArrowLeft':
      return INPUT.LEFT
    case 'KeyD':
    case 'ArrowRight':
      return INPUT.RIGHT
    case 'Space':
      return INPUT.JUMP
    case 'ShiftLeft':
    case 'ShiftRight':
      return INPUT.SPRINT
    case 'KeyC':
    case 'ControlLeft':
      return INPUT.DESCEND
    case 'KeyX':
      return INPUT.DODGE
    default:
      return 0
  }
}

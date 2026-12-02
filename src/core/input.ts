import { INPUT } from '../sim/types'

/**
 * Keyboard + pointer-lock input. Produces the bitmask the sim core consumes and
 * the yaw/pitch the camera uses. No allocation in the hot path: the mask is a
 * single number rebuilt each frame.
 */
export class InputState {
  yaw = 0
  pitch = -0.12
  /** Set for exactly one tick after the key goes down. */
  private pressedThisTick = 0
  private held = 0
  private keys = new Set<string>()
  private pointerLocked = false
  readonly element: HTMLElement

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return
    const code = e.code
    if (code === 'Tab') return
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
    const limit = Math.PI / 2 - 0.05
    if (this.pitch > limit) this.pitch = limit
    if (this.pitch < -limit) this.pitch = -limit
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
    this.held = mask
    return mask | this.pressedThisTick
  }

  /** Clear one-shot bits — call after the sim has consumed a tick. */
  consumeEdges(): void {
    this.pressedThisTick = 0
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
    case 'KeyF':
      return INPUT.FLY
    case 'KeyC':
    case 'ControlLeft':
      return INPUT.DESCEND
    default:
      return 0
  }
}

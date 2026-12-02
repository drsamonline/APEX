import { INPUT } from '../sim/types'
import type { InputState } from './input'

/**
 * Touch controls.
 *
 * Two zones, the layout every mobile game converged on: a stick under the left
 * thumb for movement, a drag surface on the right for looking. Both feed the
 * same `InputState` the keyboard feeds, so nothing downstream knows or cares
 * which one is driving — the bitmask is the interface.
 */

export interface TouchControls {
  root: HTMLElement
  dispose(): void
}

export function createTouchControls(input: InputState, host: HTMLElement): TouchControls {
  const root = document.createElement('div')
  root.className = 'touch'
  root.innerHTML = `
    <div class="touch__stick" id="touch-stick"><i id="touch-knob"></i></div>
    <div class="touch__look" id="touch-look"></div>
  `
  host.appendChild(root)

  const stick = root.querySelector('#touch-stick') as HTMLElement
  const knob = root.querySelector('#touch-knob') as HTMLElement
  const look = root.querySelector('#touch-look') as HTMLElement

  let stickId: number | null = null
  let stickOrigin = { x: 0, y: 0 }
  let lookId: number | null = null
  let lookLast = { x: 0, y: 0 }

  const onStickStart = (event: PointerEvent): void => {
    if (stickId !== null) return
    stickId = event.pointerId
    const rect = stick.getBoundingClientRect()
    stickOrigin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    stick.setPointerCapture(event.pointerId)
    moveStick(event)
  }

  const moveStick = (event: PointerEvent): void => {
    const dx = event.clientX - stickOrigin.x
    const dy = event.clientY - stickOrigin.y
    const radius = 52
    const len = Math.hypot(dx, dy) || 1
    const scale = Math.min(1, len / radius)
    knob.style.transform = `translate(${(dx / len) * radius * scale}px, ${(dy / len) * radius * scale}px)`
    // Screen down is +y, and forward is -z: the y axis flips here.
    input.setTouchMove((dx / len) * scale, -(dy / len) * scale)
  }

  const onStickEnd = (event: PointerEvent): void => {
    if (event.pointerId !== stickId) return
    stickId = null
    knob.style.transform = 'translate(0px, 0px)'
    input.setTouchMove(0, 0)
  }

  const onLookStart = (event: PointerEvent): void => {
    if (lookId !== null) return
    lookId = event.pointerId
    lookLast = { x: event.clientX, y: event.clientY }
    look.setPointerCapture(event.pointerId)
  }

  const onLookMove = (event: PointerEvent): void => {
    if (event.pointerId !== lookId) return
    input.touchLook(event.clientX - lookLast.x, event.clientY - lookLast.y)
    lookLast = { x: event.clientX, y: event.clientY }
  }

  const onLookEnd = (event: PointerEvent): void => {
    if (event.pointerId === lookId) lookId = null
  }

  stick.addEventListener('pointerdown', onStickStart)
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId === stickId) moveStick(e)
  })
  stick.addEventListener('pointerup', onStickEnd)
  stick.addEventListener('pointercancel', onStickEnd)
  look.addEventListener('pointerdown', onLookStart)
  look.addEventListener('pointermove', onLookMove)
  look.addEventListener('pointerup', onLookEnd)
  look.addEventListener('pointercancel', onLookEnd)

  return {
    root,
    dispose: () => root.remove()
  }
}

/** True when the device is better served by touch than by pointer lock. */
export function prefersTouch(): boolean {
  if (typeof matchMedia !== 'function') return false
  return matchMedia('(pointer: coarse)').matches
}

export const TOUCH_BITS = INPUT

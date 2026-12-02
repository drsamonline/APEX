/** Wire protocol between the page and the physics worker. One clock, no timers. */

export interface InitMessage {
  type: 'init'
  seed: number
  gravity: number
  spawn: { x: number; y: number; z: number }
}

export interface StepMessage {
  type: 'step'
  seq: number
  /** Fixed step length in seconds — always 1/60. */
  dt: number
  /** Desired translation for this step, already multiplied by dt. */
  dx: number
  dy: number
  dz: number
}

export interface ResetMessage {
  type: 'reset'
  seq: number
}

export type ToWorker = InitMessage | StepMessage | ResetMessage

export interface ReadyMessage {
  type: 'ready'
  buildMs: number
  colliderCount: number
}

export interface StateMessage {
  type: 'state'
  seq: number
  x: number
  y: number
  z: number
  grounded: boolean
  /** Worker-side time for the step, milliseconds. */
  stepMs: number
}

export interface ErrorMessage {
  type: 'error'
  message: string
}

export type FromWorker = ReadyMessage | StateMessage | ErrorMessage

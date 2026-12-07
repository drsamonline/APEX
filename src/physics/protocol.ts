/** Wire protocol between the page and the physics worker. One clock, no timers. */

export interface InitMessage {
  type: 'init'
  seed: number
  gravity: number
  /** Page base URL, so the worker can find `wasm/` without `document`. */
  baseUrl: string
  /** Where the page decided the player starts — one decision, not two. */
  spawn: { x: number; z: number }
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
  /** Flying is a different movement mode: no ground snap, and down is allowed. */
  flying?: boolean
}

export interface ResetMessage {
  type: 'reset'
  seq: number
}

/** Floating-origin rebase: translate every body by (-dx, -dz). */
export interface RebaseMessage {
  type: 'rebase'
  seq: number
  dx: number
  dz: number
}

/** Move the capsule outright. Used by the debug harness to force streaming. */
export interface TeleportMessage {
  type: 'teleport'
  seq: number
  x: number
  z: number
  /** Optional altitude; defaults to just above the ground. */
  y?: number
}

/** A radial impulse — how a superpower touches the world. */
export interface ImpulseMessage {
  type: 'impulse'
  x: number
  y: number
  z: number
  radius: number
  strength: number
  /** Extra upward bias, 0..1, so a shockwave launches rather than shoves. */
  up: number
}

export type ToWorker =
  | InitMessage
  | StepMessage
  | ResetMessage
  | RebaseMessage
  | TeleportMessage
  | ImpulseMessage

export interface ReadyMessage {
  type: 'ready'
  buildMs: number
  colliderCount: number
  spawn: { x: number; y: number; z: number }
  terrainBuildMs: number
  terrainBackend: 'wasm' | 'ts'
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
  /** How many times the terrain heightfield has been rebuilt. */
  terrainBuilds: number
  /** Dynamic bodies currently simulated. */
  activeBodies: number
  /** Dynamic bodies parked outside the activation radius. */
  sleepingBodies: number
}

export interface ImpulseResultMessage {
  type: 'impulse-result'
  affected: number
  bodies: number
}

export interface ErrorMessage {
  type: 'error'
  message: string
}

export type FromWorker = ReadyMessage | StateMessage | ImpulseResultMessage | ErrorMessage

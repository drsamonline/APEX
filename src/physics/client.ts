import type { FromWorker, ToWorker } from './protocol'
import { CAPSULE_CENTRE_OFFSET } from './constants'

/**
 * Page-side handle for the physics worker.
 *
 * Backpressure matters more than completeness here: if the worker falls behind
 * we drop the queued step instead of letting latency compound. At 60 Hz a
 * dropped step is invisible; a growing queue is a permanently sluggish player.
 */

export interface PhysicsState {
  x: number
  y: number
  z: number
  grounded: boolean
}

const MAX_IN_FLIGHT = 3

export class PhysicsClient {
  readonly worker: Worker
  state: PhysicsState = { x: 0, y: 3.2, z: 6, grounded: false }
  ready = false
  buildMs = 0
  colliderCount = 0
  spawn = { x: 0, y: 6, z: 6 }
  terrainBuildMs = 0
  terrainBackend: 'wasm' | 'ts' = 'ts'
  terrainBuilds = 0
  lastImpulse: { affected: number; bodies: number } | null = null
  activeBodies = 0
  sleepingBodies = 0
  /** Round-trip time of the most recent completed step, milliseconds. */
  rttMs = 0
  /** Worker-side cost of the most recent step, milliseconds. */
  stepMs = 0
  dropped = 0

  private seq = 0
  private inFlight = 0
  private sentAt = new Map<number, number>()
  private lastRttSamples: number[] = []
  private onReady?: () => void
  private onError?: (message: string) => void

  constructor(seed = 0xa9e7, gravity = -24, spawn = { x: 0, z: 6 }) {
    this.worker = new Worker(new URL('./physics.worker.ts', import.meta.url), {
      type: 'module',
      name: 'apex-physics'
    })
    this.worker.onmessage = (event: MessageEvent<FromWorker>) => this.handle(event.data)
    this.worker.onerror = (event) => {
      this.onError?.(event.message || 'physics worker crashed')
    }
    this.post({ type: 'init', seed, gravity, baseUrl: document.baseURI, spawn })
  }

  whenReady(): Promise<void> {
    if (this.ready) return Promise.resolve()
    return new Promise((resolve) => {
      this.onReady = resolve
    })
  }

  setErrorHandler(fn: (message: string) => void): void {
    this.onError = fn
  }

  /** Queue one fixed step. Returns false when the worker is saturated. */
  step(dt: number, vx: number, vy: number, vz: number, flying = false): boolean {
    if (!this.ready) return false
    if (this.inFlight >= MAX_IN_FLIGHT) {
      this.dropped++
      return false
    }
    this.seq++
    this.inFlight++
    this.sentAt.set(this.seq, performance.now())
    this.post({ type: 'step', seq: this.seq, dt, dx: vx * dt, dy: vy * dt, dz: vz * dt, flying })
    return true
  }

  reset(): void {
    this.seq++
    this.post({ type: 'reset', seq: this.seq })
  }

  /** Radial impulse on every dynamic body inside the radius. */
  impulse(payload: { x: number; y: number; z: number; radius: number; strength: number; up: number }): void {
    this.post({ type: 'impulse', ...payload })
  }

  /** Move the capsule outright — debug and test harness only. */
  teleport(x: number, z: number, y?: number): void {
    this.seq++
    this.post({ type: 'teleport', seq: this.seq, x, z, y })
  }

  /** Translate every body in the worker. Part of the floating-origin rebase. */
  rebase(dx: number, dz: number): void {
    this.seq++
    this.post({ type: 'rebase', seq: this.seq, dx, dz })
  }

  /** Capsule centre → feet, for placing the rendered mesh. */
  get feetOffset(): number {
    return CAPSULE_CENTRE_OFFSET
  }

  get medianRtt(): number {
    if (this.lastRttSamples.length === 0) return this.rttMs
    const sorted = [...this.lastRttSamples].sort((a, b) => a - b)
    return sorted[Math.floor(sorted.length / 2)]
  }

  dispose(): void {
    this.worker.terminate()
  }

  private post(msg: ToWorker): void {
    this.worker.postMessage(msg)
  }

  private handle(msg: FromWorker): void {
    switch (msg.type) {
      case 'ready':
        this.ready = true
        this.buildMs = msg.buildMs
        this.colliderCount = msg.colliderCount
        this.spawn = msg.spawn
        this.terrainBuildMs = msg.terrainBuildMs
        this.terrainBackend = msg.terrainBackend
        this.state.x = msg.spawn.x
        this.state.y = msg.spawn.y
        this.state.z = msg.spawn.z
        this.onReady?.()
        break
      case 'state': {
        const sent = this.sentAt.get(msg.seq)
        if (sent !== undefined) {
          this.sentAt.delete(msg.seq)
          this.inFlight = Math.max(0, this.inFlight - 1)
          this.rttMs = performance.now() - sent
          this.lastRttSamples.push(this.rttMs)
          if (this.lastRttSamples.length > 30) this.lastRttSamples.shift()
        }
        this.state.x = msg.x
        this.state.y = msg.y
        this.state.z = msg.z
        this.state.grounded = msg.grounded
        this.stepMs = msg.stepMs
        this.terrainBuilds = msg.terrainBuilds
        this.activeBodies = msg.activeBodies
        this.sleepingBodies = msg.sleepingBodies
        break
      }
      case 'impulse-result':
        this.lastImpulse = { affected: msg.affected, bodies: msg.bodies }
        break
      case 'error':
        this.onError?.(msg.message)
        break
    }
  }
}

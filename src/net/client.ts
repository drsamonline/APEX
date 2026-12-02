import { FIXED_DT, type SimCore } from '../sim/types'

/**
 * Netcode: prediction, snapshots, reconciliation.
 *
 * The shard is authoritative and runs the *same* simulation core, so the client
 * can predict locally and be corrected only when it is actually wrong. Every
 * input is kept until the shard acknowledges the tick it belongs to; a snapshot
 * rewinds the core to the authoritative state and replays the inputs the shard
 * has not seen yet.
 *
 * The transport is deliberately an interface with a loopback implementation. A
 * loopback is not a stand-in for the real thing — it exercises the whole path,
 * including latency and correction, and it makes reconciliation measurable in a
 * test. Swapping in a WebSocket later is one class.
 */

export interface InputFrame {
  tick: number
  input: number
  yaw: number
}

export interface Snapshot {
  tick: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  stateBits: number
}

export interface Shard {
  /** Send one input. */
  send(frame: InputFrame): void
  /** Snapshots that have arrived since the last call. */
  poll(): Snapshot[]
}

/**
 * An in-process shard: a second core, a latency queue and a snapshot cadence.
 * Everything the real shard would do, minus the socket.
 */
export class LoopbackShard implements Shard {
  private core: SimCore
  private queue: Array<{ arriveAt: number; frame: InputFrame }> = []
  private outbox: Snapshot[] = []
  private tick = 0
  private clock = 0
  private snapshotEvery: number
  private latencyMs: number

  constructor(core: SimCore, options: { latencyMs?: number; snapshotEvery?: number } = {}) {
    this.core = core
    this.latencyMs = options.latencyMs ?? 60
    this.snapshotEvery = options.snapshotEvery ?? 6
  }

  send(frame: InputFrame): void {
    // Inputs are timestamped on arrival, so latency is simulated honestly:
    // the shard applies the input late, exactly as it would over a wire.
    this.queue.push({ arriveAt: this.clock + this.latencyMs, frame })
  }

  poll(): Snapshot[] {
    const out = this.outbox
    this.outbox = []
    return out
  }

  /** Advance the shard. The page calls this once per fixed step. */
  advance(dt: number): void {
    this.clock += dt * 1000
    while (this.queue.length > 0 && this.queue[0].arriveAt <= this.clock) {
      const entry = this.queue.shift()
      if (!entry) break
      this.core.tick(entry.frame.input, entry.frame.yaw, FIXED_DT)
      this.tick++
      if (this.tick % this.snapshotEvery === 0) {
        const state = this.core.read(new Float32Array(10))
        this.outbox.push({
          tick: entry.frame.tick,
          x: state[0],
          y: state[1],
          z: state[2],
          vx: state[3],
          vy: state[4],
          vz: state[5],
          stateBits: state[8]
        })
      }
    }
  }
}

export interface NetStats {
  sent: number
  snapshots: number
  corrections: number
  /**
   * How far ahead the client's prediction is of the shard's acknowledged state,
   * in metres. This is the latency the prediction is absorbing — it should be
   * roughly speed × latency, not zero.
   */
  meanLead: number
  maxLead: number
  /**
   * How much the replay changed the predicted position, in metres. If the core
   * is deterministic and the inputs match, replaying them must reproduce the
   * same state — so this should be zero, and anything else is a real bug.
   */
  meanResidual: number
  maxResidual: number
  /** Inputs the shard has not acknowledged yet. */
  pending: number
}

export class NetClient {
  readonly stats: NetStats = {
    sent: 0,
    snapshots: 0,
    corrections: 0,
    meanLead: 0,
    maxLead: 0,
    meanResidual: 0,
    maxResidual: 0,
    pending: 0
  }

  private shard: Shard
  private core: SimCore
  private history: InputFrame[] = []
  private tickCount = 0
  private scratch = new Float32Array(10)

  constructor(core: SimCore, shard: Shard) {
    this.core = core
    this.shard = shard
  }

  /** Send this tick's input and keep it until the shard acknowledges it. */
  sendInput(input: number, yaw: number): void {
    this.tickCount++
    const frame: InputFrame = { tick: this.tickCount, input, yaw }
    this.history.push(frame)
    if (this.history.length > 240) this.history.shift()
    this.shard.send(frame)
    this.stats.sent++
    this.stats.pending = this.history.length
  }

  /**
   * Apply any snapshots that arrived. Returns the correction applied this call,
   * in metres — zero when the prediction was right.
   */
  reconcile(): number {
    const snapshots = this.shard.poll()
    if (snapshots.length === 0) return 0

    let correction = 0
    for (const snapshot of snapshots) {
      this.stats.snapshots++

      const predicted = this.core.read(this.scratch)
      const beforeX = predicted[0]
      const beforeY = predicted[1]
      const beforeZ = predicted[2]

      // Prediction lead: how far ahead of the acknowledged state the client is.
      const lead = Math.hypot(beforeX - snapshot.x, beforeY - snapshot.y, beforeZ - snapshot.z)

      // Rewind to the authoritative state, then replay everything the shard has
      // not applied yet. Snapping without replaying is what makes netcode feel
      // like a rubber band; replaying is what makes it feel like nothing at all.
      this.core.setState(snapshot.x, snapshot.y, snapshot.z, snapshot.vx, snapshot.vy, snapshot.vz)
      const replay = this.history.filter((frame) => frame.tick > snapshot.tick)
      for (const frame of replay) this.core.tick(frame.input, frame.yaw, FIXED_DT)

      this.history = this.history.filter((frame) => frame.tick > snapshot.tick)
      this.stats.pending = this.history.length

      // Residual: the replay must land where the prediction already was. A
      // non-zero residual means the core is not deterministic, or the inputs
      // replayed are not the inputs predicted.
      const after = this.core.read(this.scratch)
      const residual = Math.hypot(after[0] - beforeX, after[1] - beforeY, after[2] - beforeZ)

      this.stats.corrections++
      this.stats.meanLead += (lead - this.stats.meanLead) * 0.15
      if (lead > this.stats.maxLead) this.stats.maxLead = lead
      this.stats.meanResidual += (residual - this.stats.meanResidual) * 0.15
      if (residual > this.stats.maxResidual) this.stats.maxResidual = residual
      correction = residual
    }
    return correction
  }
}

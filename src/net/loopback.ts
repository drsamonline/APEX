import { TsCore } from '../sim/ts-core'
import { LoopbackShard, NetClient, type NetStats } from './client'

/**
 * A self-contained netcode harness.
 *
 * It runs two cores — a client and a shard — against the same input stream, with
 * simulated latency, and measures how far the client's prediction had to be
 * corrected. It deliberately does not drive the rendered player: the physics
 * worker owns that, and reconciling the render path against a shard with no
 * terrain would only prove that two different worlds disagree.
 *
 * What it does prove is the mechanism: prediction, rewind, replay, and a
 * correction that stays near zero when the shard and client agree.
 */
export interface NetHarness {
  readonly stats: NetStats
  /** Call once per fixed step with the input that was used. */
  step(input: number, yaw: number, dt: number): void
}

export function createNetHarness(options: { latencyMs?: number } = {}): NetHarness {
  const clientCore = new TsCore()
  const shardCore = new TsCore()
  const shard = new LoopbackShard(shardCore, { latencyMs: options.latencyMs ?? 60 })
  const client = new NetClient(clientCore, shard)

  return {
    stats: client.stats,
    step: (input: number, yaw: number, dt: number): void => {
      // The client predicts locally, exactly as it would on a real connection.
      clientCore.tick(input, yaw, dt)
      client.sendInput(input, yaw)
      shard.advance(dt)
      client.reconcile()
    }
  }
}

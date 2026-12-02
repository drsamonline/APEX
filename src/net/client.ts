/**
 * Batch 8 — authoritative shard, client prediction, reconciliation. STUB.
 *
 * The server runs the same `apex-core` crate compiled natively. Clients send
 * input frames and reconcile against snapshots; because the world is
 * seed-deterministic only *deltas* travel over the wire.
 *
 * The wire format is already defined and round-trip tested in
 * `crates/apex-net/src/lib.rs` (12 bytes per input frame).
 */

export const PHASE = 8

export interface SnapshotHeader {
  tick: number
  serverTimeMs: number
  clientTick: number
}

export interface NetClient {
  connect(url: string): Promise<void>
  sendInput(tick: number, inputBits: number, yaw: number): void
  close(): void
}

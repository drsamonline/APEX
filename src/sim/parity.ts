import { FIXED_DT } from './types'
import { TsCore } from './ts-core'
import { loadWasmCore } from './wasm-core'

/**
 * Differential test: replay the same input tape through the Rust core and the
 * TypeScript mirror and compare checksums.
 *
 * The two implementations must agree exactly. If they drift, the browser and
 * any future authoritative shard disagree about where the player is — which is
 * the one bug a deterministic design cannot tolerate.
 */

export interface ParityResult {
  ok: boolean
  reason?: string
  ticks: number
  tsChecksum?: number
  wasmChecksum?: number
  delta?: number
}

function tape(i: number): { input: number; yaw: number } {
  const phase = i % 240
  let input: number
  if (phase < 60) input = 1 | 32 // forward + sprint
  else if (phase < 120) input = 1 | 16 // forward + jump
  else if (phase < 180) input = 8 | 64 // right + fly
  else input = 2 // back
  return { input, yaw: i * 0.01 }
}

export async function runParityCheck(ticks = 600): Promise<ParityResult> {
  const wasm = await loadWasmCore()
  if (!wasm) {
    return { ok: false, reason: 'WASM core not built — run `npm run build:wasm`', ticks: 0 }
  }

  const ts = new TsCore()
  for (let i = 0; i < ticks; i++) {
    const { input, yaw } = tape(i)
    ts.tick(input, yaw, FIXED_DT)
    wasm.tick(input, yaw, FIXED_DT)
    const grounded = i % 7 === 0
    ts.setGrounded(grounded)
    wasm.setGrounded(grounded)
  }

  const tsChecksum = ts.checksum()
  const wasmChecksum = wasm.checksum()
  const delta = Math.abs(tsChecksum - wasmChecksum)
  return { ok: delta < 1e-3, ticks, tsChecksum, wasmChecksum, delta }
}

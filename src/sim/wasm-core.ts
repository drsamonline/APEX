import { STATE_LEN, type SimCore } from './types'
import { loadWasmModule, type WasmCoreInstance } from './wasm-module'

/**
 * Loader for the Rust core. Returns `null` — never throws — when the WASM
 * package has not been built, so the page always boots on the TS mirror.
 *
 * `public/wasm/apex_core.js` + `.wasm` are produced by `npm run build:wasm`
 * locally, or by the `wasm.yml` GitHub workflow in CI.
 */

class WasmCore implements SimCore {
  readonly backend = 'wasm' as const
  readonly version: string
  private inner: WasmCoreInstance

  constructor(inner: WasmCoreInstance) {
    this.inner = inner
    this.version = inner.version
  }

  tick(input: number, yaw: number, dt: number): void {
    this.inner.tick(input, yaw, dt)
  }

  setGrounded(grounded: boolean): void {
    this.inner.set_grounded(grounded)
  }

  setPosition(x: number, y: number, z: number): void {
    this.inner.set_position(x, y, z)
  }

  setState(x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    this.inner.set_state(x, y, z, vx, vy, vz)
  }

  push(vx: number, vy: number, vz: number): void {
    // The WASM package in `public/wasm` can predate this export on a clean
    // clone; a missing push is a missing shove, not a broken frame.
    if (typeof this.inner.push === 'function') this.inner.push(vx, vy, vz)
  }

  read(out: Float32Array): Float32Array {
    const s = this.inner.state()
    for (let i = 0; i < STATE_LEN; i++) out[i] = s[i]
    return out.subarray(0, STATE_LEN)
  }

  reset(): void {
    this.inner.reset()
  }

  checksum(): number {
    return this.inner.checksum()
  }
}

export async function loadWasmCore(): Promise<SimCore | null> {
  const mod = await loadWasmModule()
  if (!mod) return null
  try {
    return new WasmCore(new mod.Core())
  } catch (err) {
    console.info('[apex] WASM core failed to construct, using TypeScript mirror.', err)
    return null
  }
}

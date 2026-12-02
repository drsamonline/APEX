import { STATE_LEN, type SimCore } from './types'

/**
 * Loader for the Rust core. Returns `null` — never throws — when the WASM
 * package has not been built, so the page always boots on the TS mirror.
 *
 * `public/wasm/apex_core.js` + `.wasm` are produced by `npm run build:wasm`
 * locally, or by the `wasm.yml` GitHub workflow in CI.
 */

interface WasmCoreInstance {
  tick(input: number, yaw: number, dt: number): void
  set_grounded(grounded: boolean): void
  set_position(x: number, y: number, z: number): void
  state(): Float32Array
  reset(): void
  checksum(): number
  version: string
  free(): void
}

interface WasmModule {
  default: (input?: RequestInfo | URL | Response | BufferSource) => Promise<unknown>
  Core: new () => WasmCoreInstance
}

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
  const base = import.meta.env.BASE_URL ?? '/'
  const jsUrl = new URL(`${base}wasm/apex_core.js`, document.baseURI).href
  const wasmUrl = new URL(`${base}wasm/apex_core_bg.wasm`, document.baseURI).href

  try {
    const head = await fetch(jsUrl, { method: 'HEAD' })
    const type = head.headers.get('content-type') ?? ''
    // A static host without the wasm package answers with its SPA fallback
    // (text/html). Treat anything that is not JavaScript as "not built".
    if (!head.ok || !/javascript|ecmascript/i.test(type)) return null
    const mod = (await import(/* @vite-ignore */ jsUrl)) as WasmModule
    await mod.default(wasmUrl)
    return new WasmCore(new mod.Core())
  } catch (err) {
    console.info('[apex] WASM core unavailable, using TypeScript mirror.', err)
    return null
  }
}

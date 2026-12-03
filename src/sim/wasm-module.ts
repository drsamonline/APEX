/**
 * One loader for the WASM module, cached.
 *
 * The simulation core and the terrain generator live in the same binary, so the
 * page instantiates it once and shares it. Returns `null` — never throws — when
 * the module has not been built, which is the normal state of a clean clone.
 */

export interface WasmCoreInstance {
  tick(input: number, yaw: number, dt: number): void
  set_grounded(grounded: boolean): void
  set_position(x: number, y: number, z: number): void
  set_state(x: number, y: number, z: number, vx: number, vy: number, vz: number): void
  push(vx: number, vy: number, vz: number): void
  state(): Float32Array
  reset(): void
  checksum(): number
  version: string
  free(): void
}

export interface WasmModule {
  default: (input?: RequestInfo | URL | Response | BufferSource) => Promise<unknown>
  Core: new () => WasmCoreInstance
  terrain_height(seed: number, x: number, z: number): number
  terrain_chunk(seed: number, x0: number, z0: number, size: number, res: number): Float32Array
  terrain_biome(h: number, slope: number, moisture: number): number
  terrain_moisture(seed: number, x: number, z: number): number
}

let cached: Promise<WasmModule | null> | null = null
let baseHref: string | null = null

/**
 * Where `wasm/` lives. The page can read it from `document`; a worker cannot, so
 * the page passes its own base URL in the init message.
 */
export function setWasmBase(href: string): void {
  baseHref = href
}

export function loadWasmModule(): Promise<WasmModule | null> {
  if (cached) return cached
  cached = load()
  return cached
}

async function load(): Promise<WasmModule | null> {
  try {
    const base = import.meta.env.BASE_URL ?? '/'
    const root =
      baseHref ??
      (typeof document !== 'undefined' ? document.baseURI : (self as unknown as { location: Location }).location.href)
    const jsUrl = new URL(`${base}wasm/apex_core.js`, root).href
    const wasmUrl = new URL(`${base}wasm/apex_core_bg.wasm`, root).href

    const head = await fetch(jsUrl, { method: 'HEAD' })
    const type = head.headers.get('content-type') ?? ''
    // A host without the package answers with its SPA fallback (text/html).
    if (!head.ok || !/javascript|ecmascript/i.test(type)) return null

    const mod = (await import(/* @vite-ignore */ jsUrl)) as WasmModule
    await mod.default(wasmUrl)
    return mod
  } catch (err) {
    console.info('[apex] WASM module unavailable, using TypeScript fallbacks.', err)
    return null
  }
}

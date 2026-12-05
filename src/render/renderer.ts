import * as THREE from 'three'

/**
 * Renderer capability ladder.
 *
 * 1. WebGPU node renderer (TSL → WGSL), reversed depth buffer.
 * 2. WebGPU node renderer forced onto WebGL2 (TSL → GLSL). Same scene graph,
 *    same materials, lower budgets.
 * 3. Plain WebGLRenderer with non-node materials, for machines where the node
 *    renderer cannot start at all.
 *
 * The WebGPU adapter is probed *before* any renderer touches the canvas: a
 * failed context claim would poison the element for the fallback.
 */

export type Backend = 'webgpu' | 'webgl2-tsl' | 'webgl2'

/** The narrow slice of renderer API the game actually uses. */
export interface ApexRenderer {
  setSize(width: number, height: number, updateStyle?: boolean): void
  setPixelRatio(ratio: number): void
  setClearColor(color: THREE.ColorRepresentation, alpha?: number): void
  render(scene: THREE.Scene, camera: THREE.Camera): void
  dispose(): void
  /**
   * Metrics differ between the two renderers: WebGLRenderer reports
   * `info.render.calls` (per frame), while the WebGPU node renderer reports
   * `info.render.calls` as a *lifetime* total and the per-frame value as
   * `info.render.drawCalls`. Always read through `readRenderInfo()`.
   */
  info: { render: Record<string, number> }
  toneMapping: THREE.ToneMapping
  toneMappingExposure: number
  shadowMap: { enabled: boolean; type: THREE.ShadowMapType }
}

export interface RendererBundle {
  renderer: ApexRenderer
  backend: Backend
  /** True when materials must be node (TSL) materials. */
  nodeBased: boolean
  adapterInfo: string
  initMs: number
}

/**
 * Per-frame draw-call and triangle counts, whichever renderer is in use.
 * Reading `info.render.calls` directly on the node renderer yields a lifetime
 * counter that climbs forever — a HUD that lies is worse than no HUD.
 */
export function readRenderInfo(renderer: ApexRenderer): { calls: number; triangles: number } {
  const render = renderer.info.render
  const calls = render.drawCalls ?? render.calls ?? 0
  const triangles = render.triangles ?? 0
  return { calls, triangles }
}

export const QUALITY = {
  webgpu: { pixelRatioCap: 2, maxDrawCalls: 100 },
  'webgl2-tsl': { pixelRatioCap: 1.5, maxDrawCalls: 60 },
  webgl2: { pixelRatioCap: 1.5, maxDrawCalls: 50 }
} as const

/**
 * Reject a promise that takes too long.
 *
 * A boot sequence that awaits something that never resolves is the worst
 * failure mode there is: the page is alive, the loader is spinning, and nothing
 * tells the player why. Every await on the way up is bounded.
 */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      }
    )
  })
}

export interface RendererOptions {
  /** Force a backend. `webgl2` is the escape hatch when a GPU path misbehaves. */
  forceBackend?: Backend
  antialias?: boolean
  pixelRatioCap?: number
  /** 0 disables shadows. */
  shadowMapSize?: number
}

export async function createRenderer(
  canvas: HTMLCanvasElement,
  options: RendererOptions = {}
): Promise<RendererBundle> {
  const antialias = options.antialias ?? true
  const pixelRatioCap = options.pixelRatioCap ?? 2
  const shadowMapSize = options.shadowMapSize ?? 0
  const t0 = performance.now()
  const dpr = Math.min(window.devicePixelRatio || 1, 2)

  const forced = options.forceBackend
  // A forced backend skips the probe entirely: the point of the escape hatch is
  // that it does not depend on the thing that is misbehaving.
  const gpu = forced === 'webgl2' || forced === 'webgl2-tsl'
    ? { available: false, info: 'forced webgl2' }
    : await withTimeout(probeWebGPU(), 5000, 'WebGPU probe').catch((err) => {
        console.warn('[apex] WebGPU probe failed, using WebGL2.', err)
        return { available: false, info: 'probe timed out' }
      })

  if (gpu.available && forced !== 'webgl2') {
    try {
      const { WebGPURenderer } = await import('three/webgpu')
      const renderer = new WebGPURenderer({
        canvas,
        antialias,
        alpha: false,
        reversedDepthBuffer: true,
        powerPreference: 'high-performance'
      })
      // A hung device request is indistinguishable from a slow one, so the
      // boot waits a bounded time and then takes the next backend down.
      await withTimeout(renderer.init(), 10000, 'WebGPU init')
      configure(renderer, shadowMapSize)
      renderer.setPixelRatio(Math.min(dpr, pixelRatioCap))
      return {
        renderer: renderer as unknown as ApexRenderer,
        backend: 'webgpu',
        nodeBased: true,
        adapterInfo: gpu.info,
        initMs: performance.now() - t0
      }
    } catch (err) {
      console.warn('[apex] WebGPU renderer failed to start, falling back.', err)
    }
  }

  try {
    const { WebGPURenderer } = await import('three/webgpu')
    const renderer = new WebGPURenderer({
      canvas,
      antialias,
      alpha: false,
      forceWebGL: true
    })
    await renderer.init()
    configure(renderer, shadowMapSize)
    renderer.setPixelRatio(Math.min(dpr, pixelRatioCap))
    return {
      renderer: renderer as unknown as ApexRenderer,
      backend: 'webgl2-tsl',
      nodeBased: true,
      adapterInfo: gpu.info,
      initMs: performance.now() - t0
    }
  } catch (err) {
    console.warn('[apex] Node renderer on WebGL2 failed, using classic WebGLRenderer.', err)
  }

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias,
    alpha: false,
    powerPreference: 'high-performance'
  })
  configure(renderer, shadowMapSize)
  renderer.setPixelRatio(Math.min(dpr, pixelRatioCap))
  return {
    renderer: renderer as unknown as ApexRenderer,
    backend: 'webgl2',
    nodeBased: false,
    adapterInfo: 'no WebGPU adapter',
    initMs: performance.now() - t0
  }
}

function configure(
  renderer: {
    toneMapping: THREE.ToneMapping
    toneMappingExposure: number
    shadowMap?: { enabled: boolean; type: THREE.ShadowMapType }
  },
  shadowMapSize = 0
): void {
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.96
  if (renderer.shadowMap) {
    renderer.shadowMap.enabled = shadowMapSize > 0
    // PCFShadowMap has been soft since r182 and PCFSoftShadowMap now just falls
    // back to it with a console warning. Say what we mean.
    renderer.shadowMap.type = THREE.PCFShadowMap
  }
}

/** Minimal structural types: WebGPU is present in Chrome but not in every TS lib. */
interface GpuAdapterLike {
  requestDevice(): Promise<{ destroy(): void } | null>
  info?: { vendor?: string; architecture?: string; description?: string }
}
interface NavigatorGpuLike {
  gpu?: { requestAdapter(options?: { powerPreference?: string }): Promise<GpuAdapterLike | null> }
}

async function probeWebGPU(): Promise<{ available: boolean; info: string }> {
  if (typeof navigator === 'undefined') return { available: false, info: 'no navigator' }
  const nav = navigator as unknown as NavigatorGpuLike
  if (!nav.gpu) return { available: false, info: 'navigator.gpu missing' }
  try {
    const adapter = await nav.gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter) return { available: false, info: 'no adapter' }
    const device = await adapter.requestDevice()
    if (!device) return { available: false, info: 'no device' }
    const label = adapter.info?.vendor ?? adapter.info?.architecture ?? adapter.info?.description ?? 'adapter'
    device.destroy()
    return { available: true, info: label }
  } catch (err) {
    return { available: false, info: err instanceof Error ? err.message : 'probe failed' }
  }
}

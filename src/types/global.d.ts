import type { MetricSummary } from '../metrics/collector'

declare global {
  interface Window {
    __APEX?: {
      backend: string
      core: string
      adapter: string
      groundMaterial: string
      groundMaterialError: string | null
      rendererInitMs: number
      physicsBuildMs: number
      colliders: number
      report: () => MetricSummary
      state: () => number[]
      physics: () => { x: number; y: number; z: number; grounded: boolean }
      reset: () => void
      stop: () => void
      parity: () => Promise<{
        ok: boolean
        reason?: string
        ticks: number
        tsChecksum?: number
        wasmChecksum?: number
        delta?: number
      }>
      debug: { scene: unknown; renderer: unknown; physics: unknown; sim: unknown }
    }
  }
}

export {}

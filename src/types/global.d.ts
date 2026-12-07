import type { MetricSummary } from '../metrics/collector'

declare global {
  interface Window {
    __APEX?: {
      backend: string
      core: string
      adapter: string
      quality: string
      qualityInfo: () => { quality: string; source: string; profile: unknown }
      effects: () => { worst: { name: string; ms: number }; total: number; all: { name: string; ms: number }[] }
      bootMs: () => number
      setQuality: (quality: string) => { saved: string; profiles: string[] }
      terrainBackend: string
      terrainMaterial: string
      groundMaterialError: string | null
      rendererInitMs: number
      physicsBuildMs: number
      colliders: number
      chunks: () => Record<string, number | boolean>
      resetChunkStats: () => void
      benchChunks: (n?: number) => { avg: number; max: number; min: number }
      heightAt: (x: number, z: number) => number
      origin: () => { x: number; z: number; rebases: number }
      teleport: (x: number, z: number, y?: number) => void
      rebaseNow: () => void
      report: () => MetricSummary
      state: () => number[]
      physics: () => { x: number; y: number; z: number; grounded: boolean }
      reset: () => void
      stop: () => void
      audio: () => { muted: boolean; bed: string | null; tension: number }
      anim: () => { state: string; weights: Record<string, number> }
      jitter: () => { meanMm: number; peakMm: number }
      bodies: () => { active: number; sleeping: number }
      powers: () => {
        selected: string | null
        energy: number
        cooldowns: Record<string, number>
        casts: number
        lastImpulse: { affected: number; bodies: number } | null
      }
      particles: () => { capacity: number; spawned: number }
      cast: (index?: number) => { ability: unknown; reason?: string }
      health: () => { hp: number; knockedOut: boolean }
      dodges: () => number
      lastBits: () => number
      powersAvailable: () => { selected: string | null; locked: string[]; unlocked: number }
      marker: () => { visible: boolean }
      scatter: () => { trees: number; rocks: number; builds: number; buildMs: number }
      waterInfo: () => { updates: number; lastMs: number; maxMs: number; hz: number }
      net: () => {
        sent: number
        snapshots: number
        corrections: number
        meanLead: number
        maxLead: number
        meanResidual: number
        maxResidual: number
        pending: number
      } | null
      missions: () => {
        active: string | null
        title: string | null
        progress: number
        completed: string[]
        remaining: number
        xp: number
        unlocked: string[]
        objective: { title: string; kind: string | null; hint: string; distance: number | null; progress: number; x: number | null; z: number | null } | null
      }
      npcs: () => {
        count: number
        alerted: number
        standing: number
        knockedOut: number
        states: number[]
        snapshot: { centre: { x: number; z: number }; npcs: Array<{ x: number; z: number; y: number; canSee: boolean }> }
        director: { tension: number; spawnRate: number }
      }
      save: () => boolean
      blastAt: (x: number, z: number, radius?: number, strength?: number) => { hit: number; downed: number }
      hudWrites: () => { written: number; skipped: number }
      previewFigure: (yaw?: number, distance?: number) => { x: number; z: number }
      degraded: () => string[]
      motion: (on?: boolean) => { allowed: boolean; shakeStrength: number }
      trauma: () => number
      dodges: () => number
      dodgeState: () => { cooldown: number; invulnerable: number }
      cameraInfo: () => { x: number; y: number; z: number; distanceFromPlayer: number; pitch: number }
      endingVisible: () => boolean
      showEnding: () => boolean
      restart: () => boolean
      hudVisible: () => boolean
      setTime: (t: number) => string | null
      lighting: () => { sunIntensity: number; sunColour: string; exposure: number; moment: string; time: number }
      atmosphere: () => {
        timeOfDay: number | null
        phase: string | null
        weather: string
        post: boolean
        seaLevel: number
      }
      setWeather: (kind: string) => string
      parity: () => Promise<{
        ok: boolean
        reason?: string
        ticks: number
        tsChecksum?: number
        wasmChecksum?: number
        delta?: number
      }>
      debug: { camera: unknown; player: unknown; scene: unknown; renderer: unknown; physics: unknown; sim: unknown; streamer: unknown }
    }
  }
}

export {}

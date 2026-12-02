/**
 * Quality presets.
 *
 * The Blueprint's rule for Batch 6 is that the mobile preset is a first-class
 * rendering path, not a degraded desktop one — so it is a table of numbers that
 * every system reads, rather than a pile of `if (isMobile)` branches scattered
 * through the code.
 *
 * Detection is deliberately conservative: a coarse pointer or a small viewport
 * means `low`, a discrete-GPU-shaped device means `high`, everything else
 * `medium`. The user can override it, and the override is saved.
 */

export type Quality = 'low' | 'medium' | 'high'

export interface QualityProfile {
  pixelRatioCap: number
  /** Terrain quadtree: nothing beyond this distance is built. */
  terrainViewDistance: number
  terrainChunkRes: number
  terrainBuildBudgetMs: number
  /** Particle pool capacity. */
  particles: number
  /** Per-cast particle ceiling, so one power cannot eat the pool. */
  particlesPerCast: number
  bloom: boolean
  /** Multiplier on weather spawn rates. */
  weatherScale: number
  drawCallBudget: number
  antialias: boolean
  /** Shadow map resolution; 0 disables shadows entirely. */
  shadowMapSize: number
  /** Half-extent of the shadow camera around the player, metres. */
  shadowRadius: number
}

export const PROFILES: Record<Quality, QualityProfile> = {
  low: {
    pixelRatioCap: 1,
    terrainViewDistance: 320,
    terrainChunkRes: 14,
    terrainBuildBudgetMs: 1.5,
    particles: 12_000,
    particlesPerCast: 4_000,
    bloom: false,
    weatherScale: 0.35,
    drawCallBudget: 50,
    antialias: false,
    shadowMapSize: 512,
    shadowRadius: 40
  },
  medium: {
    pixelRatioCap: 1.5,
    terrainViewDistance: 520,
    terrainChunkRes: 20,
    terrainBuildBudgetMs: 2.5,
    particles: 48_000,
    particlesPerCast: 12_000,
    bloom: true,
    weatherScale: 0.7,
    drawCallBudget: 80,
    antialias: true,
    shadowMapSize: 1024,
    shadowRadius: 60
  },
  high: {
    pixelRatioCap: 2,
    terrainViewDistance: 700,
    terrainChunkRes: 26,
    terrainBuildBudgetMs: 3,
    particles: 100_000,
    particlesPerCast: 24_000,
    bloom: true,
    weatherScale: 1,
    drawCallBudget: 100,
    antialias: true,
    shadowMapSize: 2048,
    shadowRadius: 80
  }
}

export const QUALITY_KEY = 'apex.quality'

/** Best guess from what the browser will tell us. */
export function detectQuality(): Quality {
  if (typeof navigator === 'undefined') return 'medium'
  const nav = navigator as Navigator & { deviceMemory?: number }
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  const narrow = Math.min(window.innerWidth, window.innerHeight) < 720
  const memory = nav.deviceMemory ?? 8
  const cores = nav.hardwareConcurrency ?? 4

  if (coarse || narrow || memory <= 4 || cores <= 4) return 'low'
  if (memory >= 8 && cores >= 8 && window.devicePixelRatio <= 2) return 'high'
  return 'medium'
}

export function readQualityOverride(): Quality | null {
  try {
    const stored = localStorage.getItem(QUALITY_KEY)
    if (stored === 'low' || stored === 'medium' || stored === 'high') return stored
  } catch {
    /* storage blocked */
  }
  return null
}

export function writeQualityOverride(quality: Quality): void {
  try {
    localStorage.setItem(QUALITY_KEY, quality)
  } catch {
    /* storage blocked; the choice lasts this session */
  }
}

export function resolveQuality(): {
  quality: Quality
  profile: QualityProfile
  source: 'url' | 'saved' | 'detected'
} {
  // `?quality=high` beats everything: it is how a reviewer or a test asks for a
  // specific path without clearing storage.
  if (typeof location !== 'undefined') {
    const requested = new URLSearchParams(location.search).get('quality')
    if (requested === 'low' || requested === 'medium' || requested === 'high') {
      return { quality: requested, profile: PROFILES[requested], source: 'url' }
    }
  }
  const saved = readQualityOverride()
  if (saved) return { quality: saved, profile: PROFILES[saved], source: 'saved' }
  const detected = detectQuality()
  return { quality: detected, profile: PROFILES[detected], source: 'detected' }
}

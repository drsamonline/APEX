/**
 * Versioned, self-healing localStorage persistence.
 *
 * Ported from `drsamonline/eldervale` (`game/src/core/SaveSystem.ts`), which got
 * the important part right: a save is untrusted input. Every field is coerced
 * with a fallback, every version is migrated in place, and nothing throws — an
 * unreadable blob returns null so the caller starts a new game instead of
 * showing a white screen.
 *
 * APEX stores far less than a quest RPG does: where the player is, in world
 * coordinates rather than origin-relative ones, because the floating origin
 * moves the frame underneath them.
 */

export const SAVE_KEY = 'apex.save'
export const SAVE_VERSION = 2

export interface SaveSettings {
  volume: number
  muted: boolean
  sensitivity: number
  invertY: boolean
}

export interface SaveStats {
  /** Metres travelled on the ground and in the air. */
  distance: number
  /** Highest point reached, metres. */
  maxAltitude: number
  seconds: number
}

export interface SaveProgress {
  /** Mission ids finished, in order. */
  completed: string[]
  xp: number
  /** Ability ids earned. */
  unlocked: string[]
}

export interface SaveSky {
  /** Time of day, 0..1. */
  time: number
  weather: string
}

export interface SaveData {
  version: number
  timestamp: number
  /** World coordinates — the origin rebase must not move a save. */
  player: { x: number; y: number; z: number; yaw: number; pitch: number }
  world: { seed: number; originX: number; originZ: number }
  settings: SaveSettings
  stats: SaveStats
  progress: SaveProgress
  sky: SaveSky
  health: number
}

export const DEFAULT_SETTINGS: SaveSettings = {
  volume: 0.32,
  muted: false,
  sensitivity: 1,
  invertY: false
}

export function emptySave(seed: number, spawn: { x: number; y: number; z: number }): SaveData {
  return {
    version: SAVE_VERSION,
    timestamp: Date.now(),
    player: { x: spawn.x, y: spawn.y, z: spawn.z, yaw: 0, pitch: -0.12 },
    world: { seed, originX: 0, originZ: 0 },
    settings: { ...DEFAULT_SETTINGS },
    stats: { distance: 0, maxAltitude: spawn.y, seconds: 0 },
    progress: { completed: [], xp: 0, unlocked: [] },
    sky: { time: 0.34, weather: 'clear' },
    health: 100
  }
}

const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** Coerce anything that came out of storage into a valid save. */
export function coerce(raw: unknown, seed: number, spawn: { x: number; y: number; z: number }): SaveData {
  const base = emptySave(seed, spawn)
  if (!raw || typeof raw !== 'object') return base
  const rec = raw as Record<string, unknown>

  const player = (rec.player ?? {}) as Record<string, unknown>
  const world = (rec.world ?? {}) as Record<string, unknown>
  const settings = (rec.settings ?? {}) as Record<string, unknown>
  const stats = (rec.stats ?? {}) as Record<string, unknown>
  const progress = (rec.progress ?? {}) as Record<string, unknown>
  const sky = (rec.sky ?? {}) as Record<string, unknown>

  const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 32) : []

  // A save from a different seed is a different world: keep the settings, drop
  // the position. Silently teleporting into terrain that is not there is worse
  // than starting where the spawn search says.
  const savedSeed = num(world.seed, seed)
  const sameWorld = savedSeed === seed

  return {
    version: SAVE_VERSION,
    timestamp: num(rec.timestamp, Date.now()),
    player: {
      x: sameWorld ? num(player.x, spawn.x) : spawn.x,
      y: sameWorld ? num(player.y, spawn.y) : spawn.y,
      z: sameWorld ? num(player.z, spawn.z) : spawn.z,
      yaw: num(player.yaw, 0),
      pitch: clamp(num(player.pitch, -0.12), -1.5, 1.5)
    },
    world: {
      seed: savedSeed,
      originX: sameWorld ? num(world.originX, 0) : 0,
      originZ: sameWorld ? num(world.originZ, 0) : 0
    },
    settings: {
      volume: clamp(num(settings.volume, DEFAULT_SETTINGS.volume), 0, 1),
      muted: settings.muted === true,
      sensitivity: clamp(num(settings.sensitivity, DEFAULT_SETTINGS.sensitivity), 0.2, 3),
      invertY: settings.invertY === true
    },
    stats: {
      distance: Math.max(0, num(stats.distance, 0)),
      maxAltitude: num(stats.maxAltitude, spawn.y),
      seconds: Math.max(0, num(stats.seconds, 0))
    },
    // v1 saves have no progress block: they load as a fresh run, which is the
    // honest reading of "this save predates progress".
    progress: {
      completed: strings(progress.completed),
      xp: Math.max(0, num(progress.xp, 0)),
      unlocked: strings(progress.unlocked)
    },
    sky: {
      time: clamp(num(sky.time, 0.34), 0, 1),
      weather: typeof sky.weather === 'string' ? sky.weather : 'clear'
    },
    health: clamp(num(rec.health, 100), 0, 100)
  }
}

export class SaveSystem {
  /** True when the last read found something it could not parse. */
  static lastLoadFailed = false
  /** True when the save on disk came from a newer build and was refused. */
  static lastLoadTooNew = false

  static has(): boolean {
    try {
      return localStorage.getItem(SAVE_KEY) !== null
    } catch {
      return false
    }
  }

  static write(data: SaveData): boolean {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ ...data, version: SAVE_VERSION, timestamp: Date.now() }))
      return true
    } catch (err) {
      console.warn('[apex] save failed (storage full or blocked)', err)
      return false
    }
  }

  static read(seed: number, spawn: { x: number; y: number; z: number }): SaveData | null {
    this.lastLoadFailed = false
    this.lastLoadTooNew = false
    let raw: string | null = null
    try {
      raw = localStorage.getItem(SAVE_KEY)
    } catch {
      return null
    }
    if (!raw) return null
    try {
      const parsed = JSON.parse(raw) as { version?: unknown } | null
      // A save from a newer build carries fields this one does not understand.
      // Loading it half-way is worse than refusing it: the player keeps their
      // progress if they go back to the newer build.
      const version = typeof parsed?.version === 'number' ? parsed.version : 0
      if (version > SAVE_VERSION) {
        this.lastLoadTooNew = true
        console.warn(`[apex] save is version ${version}, this build writes ${SAVE_VERSION} — refusing to load it`)
        return null
      }
      return coerce(parsed, seed, spawn)
    } catch {
      this.lastLoadFailed = true
      return null
    }
  }

  static clear(): void {
    try {
      localStorage.removeItem(SAVE_KEY)
    } catch {
      /* storage blocked; nothing to clear */
    }
  }
}

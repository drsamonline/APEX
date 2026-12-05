/**
 * The profiler HUD — the only arbiter of whether a feature ships.
 *
 * DOM text, updated four times a second. Deliberately not a canvas overlay:
 * drawing the profiler must not itself consume frame budget, and text nodes
 * cost nothing between updates.
 */

export interface ProfilerSample {
  backend: string
  core: string
  fps: number
  frameMs: number
  cpuMs: number
  simMs: number
  workerRttMs: number
  drawCalls: number
  triangles: number
  steps: number
  drawCallBudget: number
  chunks: number
  chunkBuildMs: number
  anim: string
  activeBodies: number
  sleepingBodies: number
  jitterMm: number
  power: string
  energy: number
  maxEnergy: number
  particles: number
  phase: string
  quality: string
  bootMs: number
  fxWorst: { name: string; ms: number }
  objective: string
  npcs: number
  alerted: number
  tension: number
  net: string
  scatter: string
  water: string
  health: number
  xp: number
  powersUnlocked: number
  dodge: number
}

export class Profiler {
  private fields: Record<string, HTMLElement | null>
  private bar: HTMLElement | null
  private lastUpdate = 0
  visible = true

  constructor(root: HTMLElement) {
    const get = (id: string): HTMLElement | null => root.querySelector(`#${id}`)
    this.fields = {
      backend: get('m-backend'),
      core: get('m-core'),
      fps: get('m-fps'),
      frame: get('m-frame'),
      cpu: get('m-cpu'),
      sim: get('m-sim'),
      worker: get('m-worker'),
      draws: get('m-draws'),
      tris: get('m-tris'),
      steps: get('m-steps'),
      chunks: get('m-chunks'),
      chunkms: get('m-chunkms'),
      anim: get('m-anim'),
      bodies: get('m-bodies'),
      jitter: get('m-jitter'),
      power: get('m-power'),
      energy: get('m-energy'),
      particles: get('m-particles'),
      phase: get('m-phase'),
      quality: get('m-quality'),
      boot: get('m-boot'),
      fx: get('m-fx'),
      objective: get('m-objective'),
      npcs: get('m-npcs'),
      net: get('m-net'),
      scatter: get('m-scatter'),
      water: get('m-water'),
      health: get('m-health'),
      xp: get('m-xp'),
      dodge: get('m-dodge')
    }
    this.bar = get('m-bar')
  }

  toggle(): void {
    this.visible = !this.visible
    const root = this.bar?.closest('.hud') as HTMLElement | null
    if (root) root.style.display = this.visible ? '' : 'none'
  }

  update(sample: ProfilerSample, nowMs: number): void {
    if (!this.visible) return
    if (nowMs - this.lastUpdate < 240) return
    this.lastUpdate = nowMs

    this.set('backend', sample.backend, 'ok')
    this.set('core', sample.core, sample.core === 'wasm' ? 'ok' : 'warn')
    this.set('fps', sample.fps.toFixed(1), grade(sample.fps, 58, 40))
    this.set('frame', `${sample.frameMs.toFixed(2)} ms`, grade(16.67 - sample.frameMs, 0.01, -4))
    this.set('cpu', `${sample.cpuMs.toFixed(2)} ms`, grade(8 - sample.cpuMs, 0.01, -3))
    this.set('sim', `${sample.simMs.toFixed(3)} ms`)
    this.set('worker', `${sample.workerRttMs.toFixed(2)} ms`)
    this.set('draws', `${sample.drawCalls} / ${sample.drawCallBudget}`, sample.drawCalls <= sample.drawCallBudget ? 'ok' : 'bad')
    this.set('tris', formatCount(sample.triangles))
    this.set('steps', String(sample.steps))
    this.set('chunks', String(sample.chunks))
    this.set('chunkms', `${sample.chunkBuildMs.toFixed(2)} ms`, sample.chunkBuildMs <= 8 ? 'ok' : sample.chunkBuildMs <= 16 ? 'warn' : 'bad')
    this.set('anim', sample.anim, 'ok')
    this.set('bodies', `${sample.activeBodies} / ${sample.activeBodies + sample.sleepingBodies}`)
    this.set('jitter', `${sample.jitterMm.toFixed(1)} mm`, sample.jitterMm <= 8 ? 'ok' : sample.jitterMm <= 30 ? 'warn' : 'bad')
    this.set('power', sample.power, 'ok')
    this.set('energy', `${Math.round(sample.energy)} / ${sample.maxEnergy}`, sample.energy > 20 ? 'ok' : 'warn')
    this.set('particles', formatCount(sample.particles))
    this.set('phase', sample.phase)
    this.set('quality', sample.quality, 'ok')
    this.set('boot', `${(sample.bootMs / 1000).toFixed(1)} s`, sample.bootMs < 15000 ? 'ok' : 'warn')
    this.set('objective', sample.objective)
    this.set('npcs', `${sample.alerted} / ${sample.npcs}`, sample.alerted > 0 ? 'warn' : 'ok')
    this.set('net', sample.net, sample.net === 'off' ? '' : 'ok')
    this.set('scatter', sample.scatter)
    this.set('water', sample.water, parseFloat(sample.water) <= 3 ? 'ok' : 'warn')
    this.set('xp', `${sample.xp} xp · ${sample.powersUnlocked}/5 powers`)
    this.set('dodge', sample.dodge > 0 ? `${sample.dodge.toFixed(1)} s` : 'ready', sample.dodge > 0 ? 'warn' : 'ok')
    const hp = Math.round(sample.health)
    this.set('health', `${hp} / 100`, hp > 60 ? 'ok' : hp > 25 ? 'warn' : 'bad')
    this.set(
      'fx',
      `${sample.fxWorst.name} ${sample.fxWorst.ms.toFixed(2)} ms`,
      sample.fxWorst.ms <= 1 ? 'ok' : sample.fxWorst.ms <= 3 ? 'warn' : 'bad'
    )

    if (this.bar) {
      const ratio = Math.min(1, sample.frameMs / 16.67)
      this.bar.style.width = `${(ratio * 100).toFixed(1)}%`
      this.bar.style.background = ratio > 1 ? '#ff6b6b' : ratio > 0.8 ? '#ffb454' : '#57e0c8'
    }
  }

  /** Last value written per field, so an unchanged reading costs nothing. */
  private lastWritten = new Map<string, string>()
  /** Writes that reached the DOM, and writes that did not need to. */
  writes = 0
  skips = 0

  /**
   * Write one HUD field, but only if it changed.
   *
   * A HUD that assigns to twenty DOM nodes every frame forces a style
   * recalculation sixty times a second to display text that mostly did not
   * change. The fields that move every frame still move; the rest are free.
   */
  private set(key: string, value: string, cls?: string): void {
    const el = this.fields[key]
    if (!el) return
    const stamp = `${value}|${cls ?? ''}`
    if (this.lastWritten.get(key) === stamp) {
      this.skips++
      return
    }
    this.writes++
    this.lastWritten.set(key, stamp)
    el.textContent = value
    el.className = `v${cls ? ` ${cls}` : ''}`
  }
}

/** Green when `margin` is positive, amber near zero, red well below. */
function grade(margin: number, okAt: number, badAt: number): string {
  if (margin >= okAt) return 'ok'
  if (margin >= badAt) return 'warn'
  return 'bad'
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(n)
}

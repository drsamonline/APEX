/**
 * Audio — everything synthesised with WebAudio. No samples, no files.
 *
 * Ported from `drsamonline/Hellgate` (`play/src/audio.js`), which solved the
 * same problem: a game with no asset budget still needs a mix. What came across
 * is the architecture — a master limiter, a positional path with occlusion, a
 * breathing drone, per-zone ambient beds, and a sound table built entirely from
 * oscillators and noise. What changed is the vocabulary: footsteps, flight and
 * wind instead of gunfire.
 *
 * The mix is a game system, not decoration. `setTension` is how the audio says
 * what the HUD says without the player reading it.
 */

/** Stereo pan and distance gain for a sound at `at`, heard from `listener`. Pure. */
export function panGain(
  at: { x: number; z: number },
  listener: { x: number; z: number; yaw: number },
  range = 26
): { pan: number; gain: number; dist: number } {
  const dx = at.x - listener.x
  const dz = at.z - listener.z
  const dist = Math.hypot(dx, dz)
  const gain = Math.max(0, 1 - dist / range)
  const fx = -Math.sin(listener.yaw)
  const fz = -Math.cos(listener.yaw)
  const pan = Math.max(-1, Math.min(1, (fx * dz - fz * dx) / Math.max(4, dist)))
  return { pan, gain, dist }
}

interface BedSpec {
  level: number
  lp: number
  hp: number
  events?: number
  decay?: number
  lfo?: [number, number]
}

/** Ambient beds: filtered noise with a slow LFO and sparse events on top. */
export const BEDS: Record<string, BedSpec> = {
  wind: { level: 0.16, lp: 1500, hp: 110, lfo: [0.07, 900] },
  gale: { level: 0.2, lp: 2600, hp: 240, lfo: [0.11, 1400] },
  valley: { level: 0.1, lp: 900, hp: 70, events: 3, decay: 0.08 },
  water: { level: 0.12, lp: 4200, hp: 500, lfo: [0.3, 300], events: 2, decay: 0.09 },
  hum: { level: 0.09, lp: 300, hp: 40 },
  // Rain is noise with the bottom taken out; snow is the same noise through a
  // much heavier filter, which is what makes it read as quiet rather than wet.
  rain: { level: 0.2, lp: 7000, hp: 900, events: 7, decay: 0.05 },
  snow: { level: 0.12, lp: 700, hp: 180, lfo: [0.05, 320] }
}

export type BedKind = keyof typeof BEDS
export type SfxName =
  | 'step'
  | 'jump'
  | 'land'
  | 'boost'
  | 'whoosh'
  | 'ui'
  | 'toggle'
  | 'spawn'
  | 'hurt'
  | 'down'

interface Listener {
  x: number
  z: number
  yaw: number
}

interface Bed {
  kind: string
  out: GainNode
  src: AudioBufferSourceNode
  lfo: OscillatorNode | null
  peak: number
  spec: BedSpec
  nextEvent: number
}

interface Drone {
  oscs: OscillatorNode[]
  lfo: OscillatorNode
  out: GainNode
  lp: BiquadFilterNode
}

export class Sfx {
  ctx: AudioContext | null = null
  master: GainNode | null = null
  limiter: DynamicsCompressorNode | null = null
  noiseBuf: AudioBuffer | null = null
  muted = false
  volume = 0.32
  listener: Listener = { x: 0, z: 0, yaw: 0 }
  /** Installed by the game: answers whether a point is in line of sight. */
  occludeTest: ((x: number, z: number) => boolean) | null = null

  private drone: Drone | null = null
  private bed: Bed | null = null
  private noiseCache = new Map<number, AudioBuffer>()
  private out: AudioNode | null = null
  private pitch = 1
  tension = 0

  setListener(x: number, z: number, yaw: number): void {
    this.listener.x = x
    this.listener.z = z
    this.listener.yaw = yaw
  }

  init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return
    }
    // No `window` (a worker, a test) and no AudioContext (a browser with audio
    // blocked) both mean the same thing: run silent, never throw. Audio failing
    // to start must not take the game with it.
    if (typeof window === 'undefined') return
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    try {
      this.ctx = new AC()
    } catch (err) {
      console.warn('[apex] audio unavailable, running silent', err)
      this.ctx = null
      return
    }
    this.master = this.ctx.createGain()
    this.master.gain.value = this.muted ? 0 : this.volume

    // A limiter on the master, not a hope. Several sounds at once stack into a
    // clip, and a clipped master is the one thing a player hears as "broken".
    const lim = this.ctx.createDynamicsCompressor()
    lim.threshold.value = -6
    lim.knee.value = 2
    lim.ratio.value = 18
    lim.attack.value = 0.003
    lim.release.value = 0.18
    this.master.connect(lim)
    lim.connect(this.ctx.destination)
    this.limiter = lim

    const len = Math.floor(this.ctx.sampleRate * 0.6)
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    this.noiseBuf = buf
  }

  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, v))
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume
  }

  setMuted(m: boolean): void {
    this.muted = m
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume
  }

  toggleMuted(): boolean {
    this.setMuted(!this.muted)
    return this.muted
  }

  private get t(): number {
    return this.ctx ? this.ctx.currentTime : 0
  }

  /** A panner and distance gain for one sound, or null when it is out of earshot. */
  private spatialOut(at: { x: number; z: number } | null): AudioNode | null {
    if (!this.ctx || !this.master) return null
    if (!at || typeof at.x !== 'number' || typeof at.z !== 'number') return this.master
    const { pan, gain } = panGain(at, this.listener)
    if (gain <= 0.03) return null
    const p = this.ctx.createStereoPanner()
    p.pan.value = pan
    const g = this.ctx.createGain()
    g.gain.value = gain * gain

    // Occlusion: something behind a hill is quieter and duller, not just quieter.
    if (this.occludeTest && !this.occludeTest(at.x, at.z)) {
      const lp = this.ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 640
      g.gain.value *= 0.45
      p.connect(lp)
      lp.connect(g)
    } else {
      p.connect(g)
    }
    g.connect(this.master)
    return p
  }

  noiseBuffer(seconds = 1): AudioBuffer | null {
    if (!this.ctx) return null
    const key = Math.round(seconds * 10) / 10
    const hit = this.noiseCache.get(key)
    if (hit) return hit
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * key))
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    this.noiseCache.set(key, buf)
    return buf
  }

  noise(dur = 0.12, gain = 0.1, type?: BiquadFilterType, f0?: number, f1?: number): void {
    if (!this.ctx || !this.noiseBuf) return
    if (!Number.isFinite(dur) || !Number.isFinite(gain)) return
    const src = this.ctx.createBufferSource()
    src.buffer = this.noiseBuf
    const filt = this.ctx.createBiquadFilter()
    filt.type = type ?? 'lowpass'
    filt.frequency.setValueAtTime(f0 ?? 1200, this.t)
    if (f1) filt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), this.t + dur)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(gain, this.t)
    g.gain.exponentialRampToValueAtTime(0.0008, this.t + dur)
    src.connect(filt).connect(g).connect(this.out ?? this.master ?? this.ctx.destination)
    src.start()
    src.stop(this.t + dur + 0.02)
  }

  tone(freq: number, dur: number, type?: OscillatorType, gain = 0.1, freqTo?: number, delay = 0): void {
    if (!this.ctx) return
    const t0 = this.t + delay
    const o = this.ctx.createOscillator()
    o.type = type ?? 'square'
    o.frequency.setValueAtTime(freq * this.pitch, t0)
    if (freqTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, freqTo), t0 + dur)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.006)
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur)
    o.connect(g).connect(this.out ?? this.master ?? this.ctx.destination)
    o.start(t0)
    o.stop(t0 + dur + 0.02)
  }

  /** A low, slowly breathing pad so silence is not dead air. */
  startDrone(): void {
    if (!this.ctx || !this.master || this.drone) return
    const ctx = this.ctx
    const out = ctx.createGain()
    out.gain.value = 0
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 320

    const oscs: OscillatorNode[] = []
    for (const [freq, detune] of [[55, -7], [55.4, 6], [82.5, 3]] as const) {
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.value = freq
      o.detune.value = detune
      o.connect(lp)
      o.start()
      oscs.push(o)
    }
    lp.connect(out).connect(this.master)
    out.gain.linearRampToValueAtTime(0.026, ctx.currentTime + 2.5)

    const lfo = ctx.createOscillator()
    const lfoGain = ctx.createGain()
    lfo.frequency.value = 0.07
    lfoGain.gain.value = 0.012
    lfo.connect(lfoGain).connect(out.gain)
    lfo.start()

    this.drone = { oscs, lfo, out, lp }
  }

  /** How much trouble the player is in, 0..1. The pad opens as the room fills. */
  setTension(t: number): void {
    const v = Math.max(0, Math.min(1, t))
    this.tension = v
    const d = this.drone
    if (!d || !this.ctx) return
    const now = this.ctx.currentTime
    d.lp.frequency.cancelScheduledValues(now)
    d.lp.frequency.setTargetAtTime(300 + v * 780, now, 0.6)
    d.out.gain.cancelScheduledValues(now)
    d.out.gain.setTargetAtTime(0.024 + v * 0.03, now, 0.8)
  }

  /** A zone's ambient bed: filtered noise, a slow LFO, sparse events. */
  startBed(kind: string, level = 1): void {
    if (!this.ctx || !this.master) return
    this.stopBed()
    const spec = BEDS[kind] ?? BEDS.hum
    const ctx = this.ctx
    const out = ctx.createGain()
    out.gain.value = 0
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuffer(3)
    src.loop = true
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = spec.lp
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = spec.hp
    src.connect(lp)
    lp.connect(hp)
    hp.connect(out)
    out.connect(this.master)
    const peak = spec.level * level
    out.gain.linearRampToValueAtTime(peak, ctx.currentTime + 1.6)

    let lfo: OscillatorNode | null = null
    if (spec.lfo) {
      lfo = ctx.createOscillator()
      const depth = ctx.createGain()
      lfo.frequency.value = spec.lfo[0]
      depth.gain.value = spec.lfo[1]
      lfo.connect(depth)
      depth.connect(lp.frequency)
      lfo.start()
    }
    src.start()
    this.bed = { kind, out, src, lfo, peak, spec, nextEvent: ctx.currentTime + 1 }
  }

  /** Sparse one-shots inside the bed: a crackle, a drip, a gust. */
  updateBed(): void {
    const b = this.bed
    if (!b || !this.ctx || !b.spec.events) return
    const ctx = this.ctx
    if (ctx.currentTime < b.nextEvent) return
    b.nextEvent = ctx.currentTime + 0.15 + Math.random() * (1.4 / b.spec.events)
    const at = ctx.currentTime + 0.02
    const g = ctx.createGain()
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 900 + Math.random() * 3200
    bp.Q.value = 2 + Math.random() * 4
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(b.peak * (0.5 + Math.random() * 0.8), at + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, at + (b.spec.decay ?? 0.08) + Math.random() * 0.12)
    const n = ctx.createBufferSource()
    n.buffer = this.noiseBuffer(0.2)
    n.connect(bp)
    bp.connect(g)
    g.connect(b.out)
    n.start(at)
    n.stop(at + 0.3)
  }

  /** Change the level of the running bed without restarting it. */
  setBedLevel(level: number): void {
    const b = this.bed
    if (!b || !this.ctx) return
    const target = Math.max(0, level)
    b.peak = target
    const now = this.ctx.currentTime
    b.out.gain.cancelScheduledValues(now)
    b.out.gain.setTargetAtTime(target, now, 0.35)
  }

  get bedKind(): string | null {
    return this.bed?.kind ?? null
  }

  stopBed(): void {
    const b = this.bed
    if (!b || !this.ctx) return
    const t = this.ctx.currentTime
    b.out.gain.cancelScheduledValues(t)
    b.out.gain.setValueAtTime(b.out.gain.value, t)
    b.out.gain.linearRampToValueAtTime(0, t + 1.2)
    try {
      b.src.stop(t + 1.3)
    } catch {
      /* already stopped */
    }
    if (b.lfo) {
      try {
        b.lfo.stop(t + 1.3)
      } catch {
        /* already stopped */
      }
    }
    this.bed = null
  }

  stopDrone(): void {
    const d = this.drone
    if (!d || !this.ctx) return
    const t = this.ctx.currentTime
    d.out.gain.cancelScheduledValues(t)
    d.out.gain.setValueAtTime(d.out.gain.value, t)
    d.out.gain.linearRampToValueAtTime(0, t + 0.8)
    for (const o of d.oscs) {
      try {
        o.stop(t + 0.9)
      } catch {
        /* already stopped */
      }
    }
    try {
      d.lfo.stop(t + 0.9)
    } catch {
      /* already stopped */
    }
    this.drone = null
  }

  play(name: SfxName, at?: { x: number; z: number } | null, opts: { gain?: number; pitch?: number } = {}): void {
    if (!this.ctx || this.muted) return
    this.pitch = 0.94 + Math.random() * 0.12
    if (opts.pitch) this.pitch *= opts.pitch
    if (at) {
      const out = this.spatialOut(at)
      if (!out) return
      this.out = out
    }

    switch (name) {
      case 'step':
        this.noise(0.1, 0.05 * (opts.gain ?? 1), 'bandpass', 240 + Math.random() * 120, 140)
        break
      case 'jump':
        this.tone(240, 0.14, 'triangle', 0.1, 460)
        this.noise(0.12, 0.06, 'highpass', 900, 400)
        break
      case 'land':
        this.noise(0.22, 0.16, 'lowpass', 900, 120)
        this.tone(90, 0.16, 'sine', 0.14, 48)
        break
      case 'boost':
        this.noise(0.4, 0.22, 'bandpass', 400, 2600)
        this.tone(120, 0.3, 'sawtooth', 0.1, 320)
        break
      case 'whoosh':
        this.noise(0.3, 0.08, 'bandpass', 1600, 700)
        break
      case 'ui':
        this.tone(720, 0.06, 'square', 0.06, 900)
        break
      case 'toggle':
        this.tone(420, 0.05, 'square', 0.07, 620)
        this.tone(620, 0.07, 'square', 0.06, 420, 0.06)
        break
      case 'hurt':
        this.tone(190, 0.16, 'sawtooth', 0.16, 90)
        this.noise(0.14, 0.12, 'bandpass', 620, 260)
        break
      case 'down':
        this.tone(240, 0.7, 'sawtooth', 0.2, 55)
        this.noise(0.8, 0.22, 'lowpass', 700, 90)
        break
      case 'spawn':
        this.tone(330, 0.2, 'sine', 0.12, 495)
        this.tone(495, 0.3, 'sine', 0.1, 660, 0.14)
        break
    }
    this.out = null
  }
}

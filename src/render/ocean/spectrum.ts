import { ifft2d } from './fft'

/**
 * Tessendorf-style ocean: a Phillips spectrum evolved in time, inverted by a 2D
 * FFT into a height field and a choppy displacement.
 *
 * This is the real thing at a small size — 64² instead of 512² — because the
 * transform runs on the CPU and has to fit a frame budget. The physics is the
 * same: deep-water dispersion ω = √(gk), conjugate symmetry so the surface stays
 * real, and a choppy term that sharpens crests and flattens troughs.
 */

export interface OceanOptions {
  /** Spectrum resolution. Must be a power of two. */
  size?: number
  /** World size covered by one tile of the spectrum, metres. */
  tile?: number
  windSpeed?: number
  windDirection?: number
  /** Overall height multiplier. */
  amplitude?: number
  choppiness?: number
}

export interface OceanField {
  size: number
  tile: number
  /** Height per grid point, metres, row-major. */
  height: Float32Array
  /** Horizontal displacement (x, z) per grid point, metres. */
  chopX: Float32Array
  chopZ: Float32Array
}

export class Ocean {
  readonly size: number
  readonly tile: number
  private amplitude: number
  private choppiness: number

  // Static spectrum, computed once.
  private h0Re: Float32Array
  private h0Im: Float32Array
  // Time-evolving spectrum, reused every update.
  private hRe: Float32Array
  private hIm: Float32Array
  private scratchRe: Float32Array
  private scratchIm: Float32Array
  private omega: Float32Array

  readonly field: OceanField

  constructor(options: OceanOptions = {}) {
    const n = options.size ?? 64
    this.size = n
    this.tile = options.tile ?? 600
    this.amplitude = options.amplitude ?? 1
    this.choppiness = options.choppiness ?? 1.1

    const count = n * n
    this.h0Re = new Float32Array(count)
    this.h0Im = new Float32Array(count)
    this.hRe = new Float32Array(count)
    this.hIm = new Float32Array(count)
    this.scratchRe = new Float32Array(count)
    this.scratchIm = new Float32Array(count)
    this.omega = new Float32Array(count)

    this.field = {
      size: n,
      tile: this.tile,
      height: new Float32Array(count),
      chopX: new Float32Array(count),
      chopZ: new Float32Array(count)
    }

    this.buildSpectrum(options.windSpeed ?? 14, options.windDirection ?? 0.35)
  }

  /** Phillips spectrum, sampled once at t = 0 with a deterministic phase. */
  private buildSpectrum(windSpeed: number, windDirection: number): void {
    const n = this.size
    const g = 9.81
    const l = (windSpeed * windSpeed) / g
    const windX = Math.cos(windDirection)
    const windZ = Math.sin(windDirection)

    let seed = 0x2f6b1d
    const rand = (): number => {
      seed ^= seed << 13
      seed >>>= 0
      seed ^= seed >>> 17
      seed ^= seed << 5
      seed >>>= 0
      return seed / 4294967296
    }

    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const idx = j * n + i
        // Signed wave numbers, centred.
        const kx = (2 * Math.PI * (i - n / 2)) / this.tile
        const kz = (2 * Math.PI * (j - n / 2)) / this.tile
        const k = Math.hypot(kx, kz)
        this.omega[idx] = Math.sqrt(g * k)

        if (k < 1e-6) {
          this.h0Re[idx] = 0
          this.h0Im[idx] = 0
          continue
        }

        const kdotw = (kx / k) * windX + (kz / k) * windZ
        const kL = k * l
        let phillips = 0
        if (kdotw > 0) {
          phillips =
            (Math.exp(-1 / (kL * kL)) / (k * k * k * k)) * kdotw * kdotw * Math.exp(-k * k * l * l * 0.01)
        }
        const scale = Math.sqrt(Math.abs(phillips)) * 1e-3

        // Gaussian-ish pair of random phases.
        const r1 = rand() * 2 - 1
        const r2 = rand() * 2 - 1
        this.h0Re[idx] = r1 * scale
        this.h0Im[idx] = r2 * scale
      }
    }
  }

  /** Evolve the spectrum to time `t` and invert it into `field`. */
  update(t: number): OceanField {
    const n = this.size
    const count = n * n
    const A = this.amplitude

    // Evolve the spectrum. No trig beyond one sin/cos pair per cell, and no
    // allocation: the scratch buffers are reused every update.
    for (let idx = 0; idx < count; idx++) {
      const i = idx % n
      const j = (idx - i) / n
      const midx = ((n - j) % n) * n + ((n - i) % n)

      const w = this.omega[idx] * t
      const cw = Math.cos(w)
      const sw = Math.sin(w)

      const aRe = this.h0Re[idx]
      const aIm = this.h0Im[idx]
      const bRe = this.h0Re[midx]
      const bIm = -this.h0Im[midx]

      // h(k,t) = h0(k)e^{iωt} + conj(h0(-k))e^{-iωt}
      this.hRe[idx] = (aRe * cw - aIm * sw + bRe * cw + bIm * sw) * A
      this.hIm[idx] = (aRe * sw + aIm * cw - bRe * sw + bIm * cw) * A
    }

    this.scratchRe.set(this.hRe)
    this.scratchIm.set(this.hIm)
    ifft2d(this.scratchRe, this.scratchIm, n)

    // The inverse transform is normalised by n twice and the Phillips spectrum
    // is scale-free, so the raw result is around 1e-5 — a perfectly flat sea.
    // Normalise to a target peak instead of hand-tuning a magic multiplier.
    const h = this.scratchRe
    let peak = 0
    for (let i = 0; i < count; i++) {
      const v = h[i] < 0 ? -h[i] : h[i]
      if (v > peak) peak = v
    }
    const gain = peak > 1e-9 ? (this.amplitude * 1.35) / peak : 0

    // Height, plus the choppy displacement as the negative gradient of that
    // height field — the same shape a second transform would give, at none of
    // the cost.
    const cell = this.tile / n
    const chop = this.choppiness
    const field = this.field
    for (let j = 0; j < n; j++) {
      const rowUp = ((j - 1 + n) % n) * n
      const rowDown = ((j + 1) % n) * n
      const row = j * n
      for (let i = 0; i < n; i++) {
        const idx = row + i
        const value = h[idx] * gain
        field.height[idx] = value

        const left = h[row + ((i - 1 + n) % n)] * gain
        const right = h[row + ((i + 1) % n)] * gain
        const down = h[rowUp + i] * gain
        const up = h[rowDown + i] * gain

        field.chopX[idx] = -((right - left) / (2 * cell)) * chop
        field.chopZ[idx] = -((up - down) / (2 * cell)) * chop
      }
    }

    return field
  }

  /** Height at a world position, bilinearly sampled from the last field. */
  sampleHeight(x: number, z: number): number {
    const n = this.size
    const u = ((x / this.tile) % 1 + 1) % 1
    const v = ((z / this.tile) % 1 + 1) % 1
    const fx = u * n
    const fz = v * n
    const i0 = Math.floor(fx) % n
    const j0 = Math.floor(fz) % n
    const i1 = (i0 + 1) % n
    const j1 = (j0 + 1) % n
    const tx = fx - Math.floor(fx)
    const tz = fz - Math.floor(fz)
    const h = this.field.height
    const a = h[j0 * n + i0]
    const b = h[j0 * n + i1]
    const c = h[j1 * n + i0]
    const d = h[j1 * n + i1]
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz
  }
}

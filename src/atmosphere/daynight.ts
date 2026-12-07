import * as THREE from 'three'
import { SKY_HORIZON } from '../render/scene'

/**
 * Day/night cycle.
 *
 * The shape is taken from `drsamonline/eldervale` (`world/DayNight.ts`): a
 * single 0..1 clock drives the sun's angle, and everything else — light colour,
 * intensity, fog, sky tint, exposure — is a function of that angle rather than
 * of a pile of timers. One number to save, one number to sync.
 */

export interface DayNightTargets {
  sun: THREE.DirectionalLight
  hemi: THREE.HemisphereLight
  scene: THREE.Scene
  sky: THREE.Mesh
  renderer?: { toneMappingExposure: number }
}

/**
 * One row per moment worth grading. Between rows everything interpolates.
 *
 * The point of a table rather than a pile of lerps is that "golden hour" becomes
 * a place in the day you can point at, tune, and see — instead of an accident of
 * two colours being mixed at 60 Hz.
 */
interface Keyframe {
  /** Time of day, 0 = midnight, 0.5 = noon. */
  t: number
  sun: number
  intensity: number
  sky: number
  exposure: number
}

const KEYFRAMES: Keyframe[] = [
  { t: 0.0, sun: 0x4a5f8a, intensity: 0.28, sky: 0x101a2a, exposure: 0.88 },
  { t: 0.21, sun: 0x5a4a6a, intensity: 0.32, sky: 0x1a1e30, exposure: 0.9 },
  { t: 0.25, sun: 0xa85a4a, intensity: 1.1, sky: 0x4a2c38, exposure: 1.0 },
  { t: 0.28, sun: 0xff9a4a, intensity: 2.5, sky: 0x7a4a3a, exposure: 1.12 },
  { t: 0.34, sun: 0xffd6a8, intensity: 2.1, sky: 0x1b3244, exposure: 0.98 },
  { t: 0.5, sun: 0xfff4e2, intensity: 2.25, sky: 0x1d3a52, exposure: 0.94 },
  { t: 0.66, sun: 0xffd6a8, intensity: 2.1, sky: 0x1b3244, exposure: 0.98 },
  { t: 0.72, sun: 0xff8a3a, intensity: 2.5, sky: 0x8a4a34, exposure: 1.12 },
  { t: 0.76, sun: 0x8a4a62, intensity: 0.9, sky: 0x4a2a3a, exposure: 1.02 },
  { t: 0.82, sun: 0x44548a, intensity: 0.34, sky: 0x1e2638, exposure: 0.9 },
  { t: 1.0, sun: 0x4a5f8a, intensity: 0.28, sky: 0x101a2a, exposure: 0.88 }
]

const WHITE = new THREE.Color(0xffffff)

export class DayNight {
  /** 0 = midnight, 0.25 = sunrise, 0.5 = noon, 0.75 = sunset. */
  time = 0.34
  /** Full cycle length in seconds. */
  cycleSeconds = 900
  paused = false

  private targets: DayNightTargets
  private sunDir = new THREE.Vector3()
  private colour = new THREE.Color()
  private skyColour = new THREE.Color()
  private sunColour = new THREE.Color()
  /** Name of the moment we are in, for the HUD. */
  get moment(): string {
    const t = this.time
    if (t < 0.2 || t >= 0.85) return 'night'
    if (t < 0.27) return 'dawn'
    if (t < 0.32) return 'golden hour'
    if (t < 0.68) return 'day'
    if (t < 0.75) return 'golden hour'
    if (t < 0.82) return 'dusk'
    return 'blue hour'
  }

  constructor(targets: DayNightTargets) {
    this.targets = targets
  }

  get phase(): 'night' | 'dawn' | 'day' | 'dusk' {
    if (this.time < 0.2 || this.time > 0.8) return 'night'
    if (this.time < 0.3) return 'dawn'
    if (this.time > 0.7) return 'dusk'
    return 'day'
  }

  /**
   * Where the sun is, as a unit vector. Used by the sky, the water and the rain.
   *
   * The vertical component is damped so the sun tops out around 45° rather than
   * passing overhead. A high sun lights every slope almost equally and the
   * terrain loses its form; a lower one gives long shading gradients and longer
   * shadows, which is most of what makes a hillside read as a hillside.
   */
  direction(): THREE.Vector3 {
    const angle = (this.time - 0.25) * Math.PI * 2
    return this.sunDir
      .set(Math.cos(angle) * 0.85, Math.sin(angle) * 0.72, Math.cos(angle) * 0.38)
      .normalize()
  }

  update(dt: number): void {
    if (!this.paused) {
      this.time = (this.time + dt / this.cycleSeconds) % 1
    }
    const dir = this.direction()
    const elevation = Math.max(-0.25, dir.y)
    const daylight = Math.max(0, Math.min(1, elevation * 2.2 + 0.15))

    const { sun, hemi, scene, sky, renderer } = this.targets

    // --- grade from the table -------------------------------------------
    let a = KEYFRAMES[0]
    let b = KEYFRAMES[KEYFRAMES.length - 1]
    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      if (this.time >= KEYFRAMES[i].t && this.time <= KEYFRAMES[i + 1].t) {
        a = KEYFRAMES[i]
        b = KEYFRAMES[i + 1]
        break
      }
    }
    const span = b.t - a.t || 1
    const k = Math.min(1, Math.max(0, (this.time - a.t) / span))
    // Smoothstep, so a keyframe reads as a moment rather than a corner.
    const blend = k * k * (3 - 2 * k)

    this.sunColour.setHex(a.sun).lerp(this.colour.setHex(b.sun), blend)
    this.skyColour.setHex(a.sky).lerp(this.colour.setHex(b.sky), blend)
    const intensity = a.intensity + (b.intensity - a.intensity) * blend
    const exposure = a.exposure + (b.exposure - a.exposure) * blend

    sun.position.copy(dir).multiplyScalar(180)
    sun.color.copy(this.sunColour)
    sun.intensity = intensity

    // The fill follows the key but never reaches it: the gap between the two is
    // what a surface's shaded side is made of.
    // A floor under the fill: without it, night is a black screen with a HUD
    // on it. The world has to stay readable at 2 a.m.
    hemi.intensity = 0.62 + daylight * 0.62

    // The dome carries its own gradient; this tints it, warm at the horizon and
    // neutral at noon, so a sunset shows in the sky and not only in the fog.
    const skyMaterial = sky.material as THREE.MeshBasicMaterial
    skyMaterial.color.copy(this.skyColour).lerp(WHITE, 0.08 + daylight * 0.7)

    // Fog must match what the dome actually shows at the horizon, which is the
    // tint *times* the dome's baked horizon colour — not the tint alone. Setting
    // fog to the bare tint left the horizon up to 78 % brighter than the fog and
    // drew a hard curved seam across the sky, which is what read as clipping.
    const horizon = new THREE.Color(SKY_HORIZON).multiply(skyMaterial.color)
    if (scene.background instanceof THREE.Color) scene.background.copy(horizon)
    else scene.background = horizon.clone()
    if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(horizon)

    if (renderer) renderer.toneMappingExposure = exposure
  }
}

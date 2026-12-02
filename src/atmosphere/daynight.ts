import * as THREE from 'three'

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
}

const NIGHT = new THREE.Color(0x0a1622)
const DAWN = new THREE.Color(0x3a2b3f)
const DAY = new THREE.Color(0x1b3244)
const DUSK = new THREE.Color(0x40263a)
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

    const { sun, hemi, scene, sky } = this.targets

    // Sun follows its own direction, at a fixed distance from the player.
    sun.position.copy(dir).multiplyScalar(180)
    // A stronger key against a stronger sky fill: the contrast between the two
    // is what gives a surface a lit side and a shaded side.
    sun.intensity = 0.1 + daylight * 2.05

    // Warm at the horizon, neutral at noon. A permanently warm key makes every
    // surface the same colour as the light and flattens the palette.
    this.colour.setHSL(0.085 + daylight * 0.05, 0.42 - daylight * 0.3, 0.6 + daylight * 0.14)
    sun.color.copy(this.colour)

    hemi.intensity = 0.24 + daylight * 0.88

    // Sky and fog share one colour, which is what stops the horizon showing a
    // seam where the terrain ends and the dome begins.
    const t = this.time
    if (t < 0.25) this.colour.copy(NIGHT).lerp(DAWN, t / 0.25)
    else if (t < 0.35) this.colour.copy(DAWN).lerp(DAY, (t - 0.25) / 0.1)
    else if (t < 0.65) this.colour.copy(DAY)
    else if (t < 0.78) this.colour.copy(DAY).lerp(DUSK, (t - 0.65) / 0.13)
    else this.colour.copy(DUSK).lerp(NIGHT, (t - 0.78) / 0.22)

    // Mutate the existing colour rather than assigning a new one: replacing
    // `scene.background` every frame makes the renderer re-resolve the clear
    // colour, and this runs at 60 Hz.
    if (scene.background instanceof THREE.Color) scene.background.copy(this.colour)
    else scene.background = this.colour.clone()
    if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(this.colour)
    const skyMaterial = sky.material as THREE.MeshBasicMaterial
    // The dome carries its own gradient; this only tints it, so night is dark
    // and noon is bright without rebuilding geometry every frame.
    skyMaterial.color.copy(this.colour).lerp(WHITE, 0.1 + daylight * 0.75)
  }
}

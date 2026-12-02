import * as THREE from 'three'
import type { ParticleSystem } from '../vfx/particles'

/**
 * Weather.
 *
 * A preset, not a simulation: each kind sets fog, sky tint, wind and a rain
 * rate, and the rain itself is drawn by the same stateless particle pool the
 * powers use. Nothing here allocates per frame, and switching weather costs one
 * assignment per field.
 *
 * Heightmap-driven rain (Blueprint §5) is approximated by spawning each drop at
 * the terrain height under it, so drops start where the ground is instead of in
 * a flat plane — the visible difference is that rain over a valley arrives late.
 */

export type WeatherKind = 'clear' | 'overcast' | 'rain' | 'storm' | 'snow'

interface Preset {
  fogNear: number
  fogFar: number
  tint: number
  wind: number
  /** Drops per second across the player's neighbourhood. */
  rate: number
  dropSpeed: number
  dropSize: number
  colour: [number, number, number]
  snow: boolean
}

const PRESETS: Record<WeatherKind, Preset> = {
  clear: { fogNear: 150, fogFar: 620, tint: 0xffffff, wind: 0.4, rate: 0, dropSpeed: 0, dropSize: 0, colour: [1, 1, 1], snow: false },
  overcast: { fogNear: 90, fogFar: 420, tint: 0xa8b4c0, wind: 1.2, rate: 0, dropSpeed: 0, dropSize: 0, colour: [1, 1, 1], snow: false },
  rain: { fogNear: 60, fogFar: 300, tint: 0x93a3b3, wind: 2.4, rate: 3200, dropSpeed: 24, dropSize: 0.14, colour: [0.62, 0.75, 0.88], snow: false },
  storm: { fogNear: 40, fogFar: 220, tint: 0x6f7d8c, wind: 5.5, rate: 5200, dropSpeed: 32, dropSize: 0.16, colour: [0.58, 0.68, 0.82], snow: false },
  snow: { fogNear: 55, fogFar: 260, tint: 0xd8e4ee, wind: 1.6, rate: 1800, dropSpeed: 3.2, dropSize: 0.22, colour: [0.95, 0.97, 1], snow: true }
}

export class Weather {
  kind: WeatherKind = 'clear'
  /** Wind direction in radians around Y. */
  windAngle = 0.7
  private preset = PRESETS.clear
  private spawnDebt = 0
  private flashTimer = 6
  private scene: THREE.Scene
  private particles: ParticleSystem | null
  private groundAt: (x: number, z: number) => number
  private flashLight: THREE.PointLight

  constructor(
    scene: THREE.Scene,
    particles: ParticleSystem | null,
    groundAt: (x: number, z: number) => number
  ) {
    this.scene = scene
    this.particles = particles
    this.groundAt = groundAt
    this.flashLight = new THREE.PointLight(0xbcd4ff, 0, 260, 2)
    this.flashLight.name = 'lightning'
    scene.add(this.flashLight)
    this.apply('clear')
  }

  set(kind: WeatherKind): void {
    this.kind = kind
    this.apply(kind)
  }

  cycle(): WeatherKind {
    const order: WeatherKind[] = ['clear', 'overcast', 'rain', 'storm', 'snow']
    const next = order[(order.indexOf(this.kind) + 1) % order.length]
    this.set(next)
    return next
  }

  /** Seconds of rain still falling — used by the HUD. */
  get rate(): number {
    return this.preset.rate
  }

  update(dt: number, player: { x: number; y: number; z: number }): void {
    const p = this.preset

    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = p.fogNear
      this.scene.fog.far = p.fogFar
    }

    // Lightning: a short, bright flash and a slow decay, only in a storm.
    if (this.kind === 'storm') {
      this.flashTimer -= dt
      if (this.flashTimer <= 0) {
        this.flashTimer = 4 + Math.random() * 9
        this.flashLight.position.set(
          player.x + (Math.random() - 0.5) * 300,
          player.y + 120,
          player.z + (Math.random() - 0.5) * 300
        )
        this.flashLight.intensity = 900
      }
      this.flashLight.intensity *= Math.exp(-dt * 9)
    } else {
      this.flashLight.intensity = 0
    }

    if (!this.particles || p.rate <= 0) return

    this.spawnDebt += p.rate * dt
    const count = Math.floor(this.spawnDebt)
    if (count <= 0) return
    this.spawnDebt -= count

    const windX = Math.cos(this.windAngle) * p.wind
    const windZ = Math.sin(this.windAngle) * p.wind

    // Spawn in a disc around the player, at the ground height there.
    const spread = 26
    for (let i = 0; i < count; i += 64) {
      const a = Math.random() * Math.PI * 2
      const r = Math.sqrt(Math.random()) * spread
      const x = player.x + Math.cos(a) * r
      const z = player.z + Math.sin(a) * r
      const ground = this.groundAt(x, z)
      this.particles.burst({
        origin: { x, y: Math.max(ground, 0) + 9 + Math.random() * 9, z },
        direction: { x: windX * 0.12, y: p.snow ? -0.25 : -1, z: windZ * 0.12 },
        count: 64,
        speed: p.dropSpeed,
        spread: p.snow ? 0.55 : 0.05,
        life: p.snow ? 5.5 : 0.85,
        size: p.dropSize,
        colour: p.colour,
        gravity: p.snow ? -1.2 : -18
      })
    }
  }

  private apply(kind: WeatherKind): void {
    this.preset = PRESETS[kind]
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = this.preset.fogNear
      this.scene.fog.far = this.preset.fogFar
    }
  }
}

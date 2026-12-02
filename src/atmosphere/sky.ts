/**
 * Batch 5 — volumetric sky, weather and post-processing. STUB.
 *
 * Ports from (see docs/REPOS.md):
 *   * `SkyeShark/Eanpa-Sky` — authored volumetric clouds, weather fronts,
 *     lightning with surface impact, day/night, three skybox options.
 *   * `owenyuwono/poseidon` or `Spiri0/Threejs-WebGPU-IFFT-Ocean` — FFT ocean.
 *   * `Humpalumps/Ultra-Water` — WebGL2 FFT ocean with shore breakers and foam.
 *
 * Batch 1 ships a vertex-coloured sky dome with no cost and no dependencies;
 * this module replaces it behind the same `buildScene` seam.
 */

export const PHASE = 5

export type WeatherKind = 'clear' | 'overcast' | 'rain' | 'storm' | 'snow'

export interface AtmospherePreset {
  name: 'low' | 'medium' | 'high'
  volumetricClouds: boolean
  cloudSteps: number
  rainDensity: number
  bloomStrength: number
  particleScale: number
}

export const PRESETS: Record<AtmospherePreset['name'], AtmospherePreset> = {
  low: { name: 'low', volumetricClouds: false, cloudSteps: 0, rainDensity: 0, bloomStrength: 0.25, particleScale: 0.5 },
  medium: { name: 'medium', volumetricClouds: true, cloudSteps: 24, rainDensity: 4000, bloomStrength: 0.4, particleScale: 0.75 },
  high: { name: 'high', volumetricClouds: true, cloudSteps: 64, rainDensity: 12000, bloomStrength: 0.6, particleScale: 1 }
}

export interface WeatherState {
  kind: WeatherKind
  windX: number
  windZ: number
  /** 0 = midnight, 0.5 = noon. */
  timeOfDay: number
}

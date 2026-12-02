import { loadWasmModule } from '../sim/wasm-module'
import * as ts from './heightmap'

/**
 * The terrain generator, WASM first and TypeScript second.
 *
 * Both the renderer and the physics worker call through this interface, so they
 * cannot disagree about where the ground is — which they would, immediately, if
 * one used the Rust path and the other the TypeScript one.
 */

export interface TerrainSource {
  backend: 'wasm' | 'ts'
  height(seed: number, x: number, z: number): number
  chunk(seed: number, x0: number, z0: number, size: number, res: number): Float32Array
  biome(h: number, slope: number, moisture: number): number
  moisture(seed: number, x: number, z: number): number
}

const TS_SOURCE: TerrainSource = {
  backend: 'ts',
  height: ts.height,
  chunk: ts.chunk,
  biome: ts.biome,
  moisture: ts.moisture
}

let cached: TerrainSource | null = null

export async function loadTerrainSource(): Promise<TerrainSource> {
  if (cached) return cached
  const mod = await loadWasmModule()
  if (mod && typeof mod.terrain_height === 'function') {
    cached = {
      backend: 'wasm',
      height: (seed, x, z) => mod.terrain_height(seed, x, z),
      chunk: (seed, x0, z0, size, res) => mod.terrain_chunk(seed, x0, z0, size, res),
      biome: (h, slope, m) => mod.terrain_biome(h, slope, m),
      moisture: (seed, x, z) => mod.terrain_moisture(seed, x, z)
    }
  } else {
    cached = TS_SOURCE
  }
  return cached
}

/** Synchronous access for the worker, which cannot await inside a message. */
export function terrainSourceSync(): TerrainSource {
  return cached ?? TS_SOURCE
}

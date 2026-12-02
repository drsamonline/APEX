/**
 * Batch 2 — streaming terrain. STUB.
 *
 * Planned: cube-sphere quadtree with a floating origin, so the camera stays near
 * render-space zero and the world shifts around it. That is what lets the same
 * scene render from orbit and from street level without float precision collapse.
 *
 * Ports from (see docs/REPOS.md):
 *   * `AskAlice/threejs-worldgen` — seeded climate, 20 blended biomes, streaming
 *     quadtree LOD, floating origin.
 *   * `CK42BB/procedural-landscapes-threejs` — WebGPU compute terrain with a
 *     WebGL2 fallback path.
 *   * `crates/apex-terrain` — heightmap, erosion, biome classification.
 *
 * The seam this plugs into already exists: `world/layout.ts` is the single
 * source of truth for static geometry, consumed by both physics and rendering.
 */

export const PHASE = 2

export interface TerrainChunk {
  id: string
  lod: number
  centre: { x: number; z: number }
  size: number
  /** Float32 heightmap, (resolution+1)^2 samples. */
  heights: Float32Array
}

export interface TerrainStreamer {
  update(cameraX: number, cameraY: number, cameraZ: number): void
  readonly residentChunks: number
  dispose(): void
}

/** Not implemented until Batch 2. */
export function createStreamer(): TerrainStreamer {
  throw new Error('APEX Batch 2: terrain streamer not implemented yet')
}

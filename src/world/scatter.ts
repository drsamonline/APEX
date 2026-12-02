/**
 * Batch 2 — instanced vegetation and prop scatter. STUB, NOT WIRED.
 *
 * Deliberately left out of the build: scattering boxes on a hillside proves
 * nothing about the pipeline, and there are no vegetation models to scatter
 * until the asset pass. It is kept as the seam, and `npm run audit` lists it as
 * the one open item from Batch 2.
 *
 * Uses `@three.ez/instanced-mesh` (InstancedMesh2) for per-instance frustum
 * culling, per-instance LOD, a dynamic BVH for raycasting and shadow LOD — none
 * of which the stock `THREE.InstancedMesh` provides. Batch 1 keeps draw calls
 * low with a single InstancedMesh for the 44 test obstacles; this module is
 * where that becomes a streamed, culled population.
 */

export const PHASE = 2

export interface ScatterLayer {
  name: string
  /** Model id from the CC0 registry. */
  assetId: string
  /** Instances per square kilometre at LOD0. */
  density: number
  lodDistances: [number, number, number]
}

export const DEFAULT_LAYERS: ScatterLayer[] = [
  { name: 'conifer', assetId: 'tree/conifer-a', density: 900, lodDistances: [80, 220, 600] },
  { name: 'rock', assetId: 'rock/granite-a', density: 400, lodDistances: [40, 120, 320] },
  { name: 'shrub', assetId: 'plant/shrub-a', density: 2400, lodDistances: [25, 70, 160] }
]

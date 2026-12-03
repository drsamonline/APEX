import * as THREE from 'three'
import type { TerrainSource } from './terrain-source'

/**
 * Streamed terrain — Batch 2.
 *
 * A quadtree centred on the player: a node splits while the player is close
 * enough to need its detail, so chunk size doubles with distance and the vertex
 * budget stays flat. Every leaf is one mesh, cached by (x, z, size), and built on
 * a per-frame time budget — a chunk never lands in a single frame, which is what
 * "no chunk spike above 20 ms" actually requires.
 *
 * Cracks between levels are hidden by skirts: the border of every chunk carries
 * a vertical apron dropped below the surface, so a T-junction against a coarser
 * neighbour shows apron, never sky.
 */

export interface TerrainOptions {
  seed: number
  /** Size of the root node in metres. */
  rootSize: number
  /** Smallest chunk, and the grid the streamer snaps to. */
  minChunkSize: number
  /** A node splits while the player is within size × this. */
  splitFactor: number
  /** Nothing beyond this distance is built. */
  viewDistance: number
  /** Hard cap on resident chunks; each one is a draw call. Zero means no cap. */
  maxChunks?: number
  /** Grid resolution per chunk edge. */
  chunkRes: number
  /** How far the apron hangs below the chunk edge, in metres. */
  skirtDepth: number
  /** Per-frame budget for building chunk geometry, in milliseconds. */
  buildBudgetMs: number
}

export const DEFAULT_TERRAIN_OPTIONS: TerrainOptions = {
  seed: 0xa9e7,
  rootSize: 2048,
  minChunkSize: 64,
  splitFactor: 1.9,
  viewDistance: 620,
  chunkRes: 24,
  skirtDepth: 30,
  buildBudgetMs: 2.5
}

export interface TerrainStats {
  resident: number
  built: number
  disposed: number
  /** Geometry build time for the most recent chunk, milliseconds. */
  lastBuildMs: number
  /** Worst single-chunk build seen since reset. */
  maxBuildMs: number
  /** Height sampling for the last chunk, milliseconds. */
  lastGenMs: number
  /** Geometry assembly for the last chunk, milliseconds. */
  lastGeomMs: number
  /** Chunks built in the most recent frame. */
  builtThisFrame: number
  /** True when the build budget forced work into the next frame. */
  throttled: boolean
}

interface Node {
  x: number
  z: number
  size: number
}

interface Resident {
  mesh: THREE.Mesh
  geometry: THREE.BufferGeometry
  material: THREE.Material
  lastSeen: number
}

export class TerrainStreamer {
  readonly group = new THREE.Group()
  readonly stats: TerrainStats = {
    resident: 0,
    built: 0,
    disposed: 0,
    lastBuildMs: 0,
    maxBuildMs: 0,
    lastGenMs: 0,
    lastGeomMs: 0,
    builtThisFrame: 0,
    throttled: false
  }

  private options: TerrainOptions
  private source: TerrainSource
  private material: THREE.Material
  private leaves: Resident[] = []
  private cache = new Map<string, Resident>()
  private pool: THREE.BufferGeometry[] = []
  private frame = 0
  /** World-space origin offset: render position = world position - origin. */
  private originX = 0
  private originZ = 0

  constructor(source: TerrainSource, material: THREE.Material, options: Partial<TerrainOptions> = {}) {
    this.source = source
    this.material = material
    this.options = { ...DEFAULT_TERRAIN_OPTIONS, ...options }
    this.group.name = 'terrain'
  }

  get seed(): number {
    return this.options.seed
  }

  /** Height of the ground at a world position. */
  heightAt(x: number, z: number): number {
    return this.source.height(this.options.seed, x, z)
  }

  /** Render-space position for a world position. */
  toRender(x: number, z: number): { x: number; z: number } {
    return { x: x - this.originX, z: z - this.originZ }
  }

  /**
   * Shift the render origin. Chunk meshes are repositioned; geometry is not
   * rebuilt, because heights are always sampled in world space.
   */
  rebase(dx: number, dz: number): void {
    this.originX += dx
    this.originZ += dz
    for (const r of this.cache.values()) {
      r.mesh.position.x -= dx
      r.mesh.position.z -= dz
    }
  }

  /**
   * Stream towards a world position. `px/pz` are world coordinates; the chunk
   * meshes are placed in render space.
   */
  update(worldX: number, worldZ: number): void {
    this.frame++
    const opts = this.options

    // Snap the root to half its size so leaves stay stable while walking.
    const half = opts.rootSize / 2
    const rootX = Math.round(worldX / half) * half - half / 2
    const rootZ = Math.round(worldZ / half) * half - half / 2

    const wanted = new Map<string, number>()
    const stack: Node[] = [{ x: rootX, z: rootZ, size: opts.rootSize }]

    while (stack.length > 0) {
      const node = stack.pop() as Node
      const cx = node.x + node.size / 2
      const cz = node.z + node.size / 2
      const dist = Math.hypot(cx - worldX, cz - worldZ)
      // Distance to the nearest point of the node, not its centre. Using the
      // centre here makes the root node look far away even when the player is
      // standing inside it, and the whole tree collapses to one giant chunk.
      const near = Math.max(0, dist - node.size * 0.707)
      if (near > opts.viewDistance) continue

      const shouldSplit =
        node.size > opts.minChunkSize && near < node.size * opts.splitFactor && near < opts.viewDistance

      if (shouldSplit) {
        const h = node.size / 2
        stack.push({ x: node.x, z: node.z, size: h })
        stack.push({ x: node.x + h, z: node.z, size: h })
        stack.push({ x: node.x, z: node.z + h, size: h })
        stack.push({ x: node.x + h, z: node.z + h, size: h })
      } else {
        wanted.set(this.key(node.x, node.z, node.size), near)
        this.touch(node, worldX, worldZ)
      }
    }

    // Cap the leaf count. Every chunk is a draw call, so an uncapped quadtree
    // will happily exceed the preset's budget on a machine that streams fast:
    // CI measured 53 against a low-preset budget of 50. Keep the nearest.
    const cap = opts.maxChunks ?? 0
    if (cap > 0 && wanted.size > cap) {
      const keep = [...wanted.entries()].sort((a, b) => a[1] - b[1]).slice(0, cap)
      wanted.clear()
      for (const [key, dist] of keep) wanted.set(key, dist)
    }

    // Retire anything the traversal did not ask for.
    for (const [key, resident] of this.cache) {
      if (!wanted.has(key)) {
        this.disposeResident(key, resident)
      }
    }

    // Build missing chunks inside the frame budget, nearest first. Order matters
    // more than it looks: an arbitrary order fills the horizon before the ground
    // under the player's feet, which reads as the world falling apart.
    const deadline = performance.now() + opts.buildBudgetMs
    this.stats.builtThisFrame = 0
    this.stats.throttled = false

    const missing: Array<[string, number]> = []
    for (const [key, dist] of wanted) {
      if (!this.cache.has(key)) missing.push([key, dist])
    }
    if (missing.length > 1) missing.sort((a, b) => a[1] - b[1])

    for (const [key] of missing) {
      if (performance.now() > deadline) {
        this.stats.throttled = true
        break
      }
      this.build(key)
    }

    this.stats.resident = this.cache.size
  }

  /** Clear the build-time high-water mark. Used after the first-build warm-up. */
  resetStats(): void {
    this.stats.maxBuildMs = 0
    this.stats.built = 0
    this.stats.disposed = 0
  }

  /**
   * Build one chunk repeatedly and report the distribution. Exists because the
   * per-chunk cost decides the streaming budget, and "it felt slow" is not a
   * measurement.
   */
  benchBuild(iterations = 24): { avg: number; max: number; min: number } {
    const res = this.options.chunkRes
    const heights = this.source.chunk(this.options.seed, 0, 0, 64, res)
    const padded = this.source.chunk(this.options.seed, -64 / res, -64 / res, 64 + 128 / res, res + 2)
    const geometry = new THREE.BufferGeometry()
    const times: number[] = []
    for (let i = 0; i < iterations; i++) {
      const t0 = performance.now()
      buildChunkGeometry(geometry, this.options, 64, heights, padded)
      times.push(performance.now() - t0)
    }
    geometry.dispose()
    return {
      avg: times.reduce((a, b) => a + b, 0) / times.length,
      max: Math.max(...times),
      min: Math.min(...times)
    }
  }

  dispose(): void {
    for (const [key, resident] of this.cache) this.disposeResident(key, resident)
    this.cache.clear()
    this.leaves = []
    for (const geometry of this.pool) geometry.dispose()
    this.pool = []
    this.material.dispose()
  }

  // --- internals -----------------------------------------------------------

  private key(x: number, z: number, size: number): string {
    return `${x.toFixed(1)}|${z.toFixed(1)}|${size.toFixed(1)}`
  }

  /** Refresh an existing chunk's recency, and make sure it is in the scene. */
  private touch(node: Node, _worldX: number, _worldZ: number): void {
    const key = this.key(node.x, node.z, node.size)
    const resident = this.cache.get(key)
    if (!resident) return
    resident.lastSeen = this.frame
    if (resident.mesh.parent !== this.group) this.group.add(resident.mesh)
  }

  private build(key: string): void {
    const [xs, zs, ss] = key.split('|')
    const x = Number(xs)
    const z = Number(zs)
    const size = Number(ss)
    const t0 = performance.now()

    const geometry = this.pool.pop() ?? new THREE.BufferGeometry()
    const genStart = performance.now()
    const res = this.options.chunkRes
    const step = size / res
    const heights = this.source.chunk(this.options.seed, x, z, size, res)
    // One padded sample so normals can see across the chunk edge.
    const padded = this.source.chunk(
      this.options.seed,
      x - step,
      z - step,
      size + 2 * step,
      res + 2
    )
    const genMs = performance.now() - genStart
    buildChunkGeometry(geometry, this.options, size, heights, padded)
    const geomMs = performance.now() - genStart - genMs
    this.stats.lastGenMs = genMs
    this.stats.lastGeomMs = geomMs

    const mesh = new THREE.Mesh(geometry, this.material)
    mesh.position.set(x - this.originX, 0, z - this.originZ)
    mesh.frustumCulled = true
    mesh.receiveShadow = true
    mesh.name = `chunk:${key}`
    this.group.add(mesh)

    const ms = performance.now() - t0
    this.stats.lastBuildMs = ms
    if (ms > this.stats.maxBuildMs) this.stats.maxBuildMs = ms
    this.stats.built++

    this.cache.set(key, { mesh, geometry, material: this.material, lastSeen: this.frame })
    this.leaves.push({ mesh, geometry, material: this.material, lastSeen: this.frame })
  }

  private disposeResident(key: string, resident: Resident): void {
    this.group.remove(resident.mesh)
    // Geometry is pooled with its buffers intact — allocation and garbage
    // collection are the expensive parts of a chunk build, and the pool is what
    // keeps the frame budget flat.
    if (this.pool.length < 64) this.pool.push(resident.geometry)
    else resident.geometry.dispose()
    this.cache.delete(key)
    this.stats.disposed++
    const idx = this.leaves.indexOf(resident)
    if (idx >= 0) this.leaves.splice(idx, 1)
  }
}

/**
 * Build a chunk's geometry in place.
 *
 * The buffers are allocated once per geometry and rewritten on every rebuild.
 * That is not premature optimisation: measuring the naive version gave an
 * average of 12.4 ms per chunk with a 1.5 ms floor — the gap was garbage
 * collection from four fresh typed arrays per build, not arithmetic.
 */
interface ChunkScratch {
  positions: Float32Array
  normals: Float32Array
  colors: Float32Array
  index: Uint32Array
  vertexCount: number
}

/** Read a padded height sample, clamping at the pad edge. */
function paddedHeight(padded: Float32Array, n: number, i: number, j: number): number {
  const pi = Math.min(n + 1, Math.max(0, i + 1))
  const pj = Math.min(n + 1, Math.max(0, j + 1))
  return padded[pj * (n + 2) + pi]
}

// Exported for `scripts/bench-chunk.sh`: the geometry assembly is the one hot
// path in the streamer that cannot be measured from inside the frame loop.
export function buildChunkGeometry(
  geometry: THREE.BufferGeometry,
  options: TerrainOptions,
  size: number,
  heights: Float32Array,
  padded: Float32Array
): void {
  const res = options.chunkRes
  const n = res + 1
  const step = size / res
  const gridCount = n * n
  // Four borders, res+1 vertices each — not 4*res. Allocating four short wrote
  // past the end of the typed array, which silently drops writes and leaves the
  // last corner of every chunk full of garbage.
  const skirtCount = 4 * (res + 1)
  const vertexCount = gridCount + skirtCount
  const indexCount = (res * res + 4 * res) * 6

  let scratch = geometry.userData.chunk as ChunkScratch | undefined
  if (!scratch || scratch.vertexCount !== vertexCount) {
    scratch = {
      positions: new Float32Array(vertexCount * 3),
      normals: new Float32Array(vertexCount * 3),
      colors: new Float32Array(vertexCount * 3),
      index: new Uint32Array(indexCount),
      vertexCount
    }
    geometry.userData.chunk = scratch
    geometry.setAttribute('position', new THREE.BufferAttribute(scratch.positions, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(scratch.normals, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(scratch.colors, 3))
    geometry.setIndex(new THREE.BufferAttribute(scratch.index, 1))
  }

  const positions = scratch.positions
  const normals = scratch.normals
  const colors = scratch.colors
  const index = scratch.index

  // Grid.
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const idx = j * n + i
      const h = heights[idx]
      positions[idx * 3] = i * step
      positions[idx * 3 + 1] = h
      positions[idx * 3 + 2] = j * step

      // Colour comes from the heights already in hand — height and slope, no
      // extra sampling. Calling the biome classifier once per vertex cost 1 250
      // WASM boundary crossings per chunk.
      const hx = heights[j * n + Math.min(res, i + 1)] - heights[j * n + Math.max(0, i - 1)]
      const hz = heights[Math.min(res, j + 1) * n + i] - heights[Math.max(0, j - 1) * n + i]
      const slope = Math.min(1, (Math.hypot(hx, hz) / (2 * step)) * 0.7)
      const c = shade(h, slope)
      colors[idx * 3] = c[0]
      colors[idx * 3 + 1] = c[1]
      colors[idx * 3 + 2] = c[2]
    }
  }

  // Skirt: an apron hanging from each border edge, hiding LOD seams.
  let v = gridCount
  const skirtEdges: Array<[number, number, number, number]> = [
    [0, 0, 1, 0],
    [res, 0, 0, 1],
    [res, res, -1, 0],
    [0, res, 0, -1]
  ]
  const skirtStart: number[] = []
  const skirtSource = new Int32Array(skirtCount)
  let skirtIdx = 0
  for (const [fi, fj, di, dj] of skirtEdges) {
    skirtStart.push(v)
    for (let k = 0; k <= res; k++) {
      const i = fi + di * k
      const j = fj + dj * k
      const gridIdx = j * n + i
      positions[v * 3] = i * step
      positions[v * 3 + 1] = heights[gridIdx] - options.skirtDepth
      positions[v * 3 + 2] = j * step
      colors[v * 3] = colors[gridIdx * 3]
      colors[v * 3 + 1] = colors[gridIdx * 3 + 1]
      colors[v * 3 + 2] = colors[gridIdx * 3 + 2]
      skirtSource[skirtIdx++] = gridIdx
      v++
    }
  }

  let p = 0
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const a = j * n + i
      const b = a + 1
      const c = a + n
      const d = c + 1
      index[p++] = a
      index[p++] = c
      index[p++] = b
      index[p++] = b
      index[p++] = c
      index[p++] = d
    }
  }

  for (let e = 0; e < 4; e++) {
    const [fi, fj, di, dj] = skirtEdges[e]
    const base = skirtStart[e]
    for (let k = 0; k < res; k++) {
      const i0 = fi + di * k
      const j0 = fj + dj * k
      const i1 = fi + di * (k + 1)
      const j1 = fj + dj * (k + 1)
      const top0 = j0 * n + i0
      const top1 = j1 * n + i1
      const bot0 = base + k
      const bot1 = base + k + 1
      index[p++] = top0
      index[p++] = bot0
      index[p++] = top1
      index[p++] = top1
      index[p++] = bot0
      index[p++] = bot1
    }
  }

  // Normals come from the height field, not from the mesh.
  //
  // computeVertexNormals() averages only the faces a vertex actually owns, so
  // every border vertex sees half a neighbourhood and its normal tilts towards
  // the missing side. The result is a visible shading crease along every chunk
  // boundary — a grid of dark lines across the world. Central differences over
  // a padded height sample are seamless, cheaper, and correct by construction.
  const inv = 1 / (2 * step)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const idx = j * n + i
      const left = paddedHeight(padded, n, i - 1, j)
      const right = paddedHeight(padded, n, i + 1, j)
      const down = paddedHeight(padded, n, i, j - 1)
      const up = paddedHeight(padded, n, i, j + 1)
      let nx = (left - right) * inv
      let nz = (down - up) * inv
      const len = Math.hypot(nx, 1, nz) || 1
      nx /= len
      const ny = 1 / len
      nz /= len
      normals[idx * 3] = nx
      normals[idx * 3 + 1] = ny
      normals[idx * 3 + 2] = nz
    }
  }

  // The apron hangs from the surface, so it inherits the surface normal. Without
  // this it is a vertical wall with a sideways normal and renders as a black
  // band along every seam.
  for (let i = 0; i < skirtIdx; i++) {
    const src = skirtSource[i]
    const dst = gridCount + i
    normals[dst * 3] = normals[src * 3]
    normals[dst * 3 + 1] = normals[src * 3 + 1]
    normals[dst * 3 + 2] = normals[src * 3 + 2]
  }

  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute
  const nrmAttr = geometry.getAttribute('normal') as THREE.BufferAttribute
  const colAttr = geometry.getAttribute('color') as THREE.BufferAttribute
  const idxAttr = geometry.getIndex() as THREE.BufferAttribute
  posAttr.needsUpdate = true
  nrmAttr.needsUpdate = true
  colAttr.needsUpdate = true
  idxAttr.needsUpdate = true

  geometry.computeBoundingSphere()
}

/**
 * Vertex colour from height and slope — the same bands the TSL terrain material
 * uses, so the fallback and the node path agree.
 */
function shade(h: number, slope: number): [number, number, number] {
  const lerp = (a: number[], b: number[], t: number): [number, number, number] => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t
  ]
  const SAND = [0.62, 0.56, 0.4]
  const GRASS = [0.17, 0.28, 0.14]
  const FOREST = [0.09, 0.18, 0.1]
  const ROCK = [0.28, 0.27, 0.28]
  const SNOW = [0.88, 0.91, 0.95]

  const t = (a: number, b: number, x: number): number => {
    const v = Math.min(1, Math.max(0, (x - a) / (b - a)))
    return v * v * (3 - 2 * v)
  }

  let c = lerp(SAND, GRASS, t(2, 7, h))
  c = lerp(c, FOREST, t(40, 72, h))
  c = lerp(c, ROCK, t(84, 112, h))
  c = lerp(c, SNOW, t(120, 140, h))
  return lerp(c, ROCK, t(0.22, 0.5, slope))
}

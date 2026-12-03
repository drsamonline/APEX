#!/usr/bin/env bash
# Terrain chunk geometry benchmark, isolated from the browser.
#
# The in-page `chunk build` row reports a number on a main thread that is also
# rasterising, and it has ranged from 1.3 ms to 59 ms for the same code. This
# runs the geometry assembly on its own, which is the only figure worth quoting.
#
# Usage: bash scripts/bench-chunk.sh
set -euo pipefail
cd "$(dirname "$0")/.."

OUT=.bench
rm -rf "$OUT"
mkdir -p "$OUT"

./node_modules/.bin/tsc src/world/terrain.ts \
  --outDir "$OUT" --module esnext --target es2022 --moduleResolution bundler \
  --skipLibCheck --types vite/client
find "$OUT" -name '*.js' -exec sed -i -E "s|from '\./([a-zA-Z]+)'|from './\1.js'|g" {} +

cat > "$OUT/bench.mjs" <<'JS'
import * as THREE from 'three'
import { buildChunkGeometry } from './world/terrain.js'

const options = {
  seed: 0xa9e7, rootSize: 2048, minChunkSize: 64, splitFactor: 1.9,
  viewDistance: 320, chunkRes: 14, skirtDepth: 30, buildBudgetMs: 2.5,
  rebuildDistance: 120
}

for (const res of [14, 20, 32, 48]) {
  const opts = { ...options, chunkRes: res }
  const n = res + 1
  const heights = new Float32Array(n * n)
  const padded = new Float32Array((res + 3) * (res + 3))
  for (let i = 0; i < heights.length; i++) heights[i] = Math.sin(i * 0.3) * 4
  for (let i = 0; i < padded.length; i++) padded[i] = Math.cos(i * 0.2) * 4

  const geometry = new THREE.BufferGeometry()
  buildChunkGeometry(geometry, opts, 64, heights, padded)  // warm up

  const times = []
  for (let i = 0; i < 200; i++) {
    const t0 = performance.now()
    buildChunkGeometry(geometry, opts, 64, heights, padded)
    times.push(performance.now() - t0)
  }
  times.sort((a, b) => a - b)
  const p = (q) => times[Math.floor(q * (times.length - 1))].toFixed(3)
  console.log(`res ${res} (${n * n} verts): min ${p(0)} ms · p50 ${p(0.5)} · p95 ${p(0.95)}`)
  geometry.dispose()
}
JS

node "$OUT/bench.mjs"
rm -rf "$OUT"

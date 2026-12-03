#!/usr/bin/env bash
# Ocean FFT benchmark, isolated from the browser.
#
# The in-game per-effect timing is measured on the main thread of a page that is
# also rasterising in software, so it reports contention as much as cost. This
# compiles the two modules and runs 200 updates in a quiet node process, which
# is the only way to get a number that means anything.
#
# Usage: bash scripts/bench-ocean.sh
set -euo pipefail
cd "$(dirname "$0")/.."

OUT=$(mktemp -d)
./node_modules/.bin/tsc src/render/ocean/spectrum.ts src/render/ocean/fft.ts \
  --outDir "$OUT" --module esnext --target es2022 --moduleResolution bundler
# tsc emits extensionless imports; node needs the extension.
sed -i "s|from './fft'|from './fft.js'|" "$OUT/spectrum.js"

cat > "$OUT/bench.mjs" <<'JS'
import { Ocean } from './spectrum.js'
for (const size of [32, 64, 128]) {
  const ocean = new Ocean({ size, tile: 1500 })
  ocean.update(0)
  const times = []
  for (let i = 0; i < 200; i++) {
    const t0 = performance.now()
    ocean.update(i * 0.05)
    times.push(performance.now() - t0)
  }
  times.sort((a, b) => a - b)
  const p = (q) => times[Math.floor(q * (times.length - 1))].toFixed(3)
  console.log(`size ${size}: min ${p(0)} ms · p50 ${p(0.5)} · p95 ${p(0.95)}`)
}
JS

node "$OUT/bench.mjs"
rm -rf "$OUT"

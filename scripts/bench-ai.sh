#!/usr/bin/env bash
# NPC benchmark, isolated from the browser.
#
# The in-page AI number is measured on a main thread that is also rasterising in
# software, so it reports contention as much as cost. This runs the same
# NpcManager against a synthetic height field in a quiet node process.
#
# Usage: bash scripts/bench-ai.sh [count]
set -euo pipefail
cd "$(dirname "$0")/.."

COUNT=${1:-8}
OUT=.bench
rm -rf "$OUT"
mkdir -p "$OUT"

# Compiled inside the repo so `import 'three'` resolves from ./node_modules.
./node_modules/.bin/tsc src/ai/npcs.ts src/ai/brain.ts \
  --outDir "$OUT" --module esnext --target es2022 --moduleResolution bundler --skipLibCheck
find "$OUT" -name '*.js' -exec sed -i -E "s|from '\./([a-zA-Z]+)'|from './\1.js'|g" {} +

cat > "$OUT/bench.mjs" <<JS
import { NpcManager } from './npcs.js'

const count = Number(process.argv[2] ?? 8)
// A smooth synthetic field: enough relief that steering has something to avoid.
const groundY = (x, z) => 12 + Math.sin(x * 0.02) * 6 + Math.cos(z * 0.017) * 5

const npcs = new NpcManager(count, groundY, { x: 0, z: 0 })
const player = { x: 0, y: 12, z: 0 }
const dt = 1 / 60

// Warm up, then measure.
for (let i = 0; i < 300; i++) {
  const a = i * 0.01
  player.x = Math.cos(a) * 20
  player.z = Math.sin(a) * 20
  npcs.update(dt, player, 4)
}

const ticks = 3000
const times = []
for (let i = 0; i < ticks; i++) {
  const a = i * 0.01
  player.x = Math.cos(a) * 20
  player.z = Math.sin(a) * 20
  const t0 = performance.now()
  npcs.update(dt, player, 4)
  times.push(performance.now() - t0)
}
times.sort((a, b) => a - b)
const p = (q) => times[Math.floor(q * (times.length - 1))]
const perTick = p(0.5)
console.log(
  \`\${count} NPCs · per tick: min \${p(0).toFixed(3)} ms · p50 \${perTick.toFixed(3)} · p95 \${p(0.95).toFixed(3)}\`
)
console.log(\`   per frame at 5 sim steps: \${(perTick * 5).toFixed(3)} ms\`)
console.log(\`   standing \${npcs.standing} of \${npcs.count}\`)
JS

node "$OUT/bench.mjs" "$COUNT"
rm -rf "$OUT"

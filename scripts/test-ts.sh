#!/usr/bin/env bash
# TypeScript test suite.
#
# The Rust side has had tests since the first batch; the TypeScript side had
# none, which is how three sign errors in the character reached a player. These
# cover the pure modules — the ones that can be tested without a browser.
#
# Usage: bash scripts/test-ts.sh
set -euo pipefail
cd "$(dirname "$0")/.."

OUT=.test-build
rm -rf "$OUT"
mkdir -p "$OUT"

./node_modules/.bin/tsc \
  src/render/ocean/fft.ts \
  src/render/ocean/spectrum.ts \
  src/core/save.ts \
  src/content/missions.ts \
  src/ai/brain.ts \
  src/audio/sfx.ts \
  src/core/clock.ts \
  src/sim/ts-core.ts \
  src/sim/types.ts \
  src/metrics/jitter.ts \
  src/world/rng.ts \
  src/world/heightmap.ts \
  src/core/quality.ts \
  src/render/character.ts \
  src/render/humanoid.ts \
  src/vfx/powers.ts \
  src/vfx/abilities.ts \
  --outDir "$OUT" --module esnext --target es2022 --moduleResolution bundler --skipLibCheck
find "$OUT" -name '*.js' -exec sed -i -E "s|from '\./([a-zA-Z]+)'|from './\1.js'|g" {} +

node --test tests/ 2>&1 | tail -30
rm -rf "$OUT"

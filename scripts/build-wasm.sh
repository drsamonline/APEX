#!/usr/bin/env bash
# Build the Rust simulation core to WASM and drop it where the page expects it.
#
# Requires: rustup (stable) + wasm-pack.
#   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
#   cargo install wasm-pack
#
# The build output is git-ignored: CI produces it on every deploy, and a clean
# clone falls back to the TypeScript mirror until you run this.
set -euo pipefail

cd "$(dirname "$0")/.."

if ! command -v wasm-pack >/dev/null 2>&1; then
  echo "wasm-pack not found. Install it with: cargo install wasm-pack" >&2
  exit 1
fi

echo "==> building apex-core (release, wasm32)"
wasm-pack build crates/apex-core \
  --target web \
  --release \
  --out-dir ../../public/wasm \
  --out-name apex_core

echo "==> wasm size"
ls -lh public/wasm/apex_core_bg.wasm
echo "done. public/wasm/ now holds apex_core.js + apex_core_bg.wasm"

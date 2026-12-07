# State of the build

One page for someone arriving cold: what this is, what it measures, what it does not, and how to check any of it yourself.

---

## What it is

A browser-based open-world superpower simulation. Procedural terrain generated in Rust and streamed from a seed, physics resolved in a Web Worker, shaders written once in TSL and compiled to both WGSL and GLSL, audio synthesised at runtime with no samples, and a simulation core that is deterministic enough to reconcile against a second copy of itself.

No install, no account, no server, no downloaded assets.

---

## What runs today

| System | State |
| :--- | :--- |
| Renderer | WebGPU node path, WebGL2 node fallback, classic WebGL as a last resort — chosen at runtime |
| Terrain | Quadtree chunks, LOD with skirts, seeded fBm in Rust, floating origin at 4 km |
| Scatter | 630 conifers and rocks, rejection-sampled on the same height function physics collides against |
| Ocean | Phillips spectrum evolved in time, inverted by a 2D FFT into a height field |
| Sky | Eleven keyframes of sun colour, intensity, sky colour and exposure; five weather presets that grade the light |
| Character | Procedural figure, palette sampled from a photograph, gait driven by stride length |
| Powers | Five, earned one per mission; stateless GPU particle pool; radial impulses and knockback on people and crates |
| Combat | Health, stagger, retaliation, dodge with i-frames, camera shake, damage vignette |
| NPCs | Pure decision machine in Rust: sight, alert, flee, attack; context steering; terrain-aware; re-homes as you travel |
| Missions | Four, data-driven, trigger-evaluated, with a beacon in the world and an ending card |
| Audio | Master limiter, positional panning with raycast occlusion, breathing drone, beds that follow weather and altitude |
| Persistence | Versioned, coercing save: position, progress, abilities, time of day, weather, health |
| Netcode | Prediction, rewind and replay against a loopback shard |

---

## What it measures

Every number below is reproducible with the script named beside it.

| Claim | Value | How to check |
| :--- | ---: | :--- |
| Main-thread CPU | 2.8 ms | profiler HUD, `cpu main` |
| Draw calls | 32–34 | profiler HUD, `draw calls` |
| Triangles | 59.5 K | profiler HUD, `triangles` |
| Step/render jitter | 0.0 mm | profiler HUD, `jitter` |
| Ocean transform, 32² | **0.28 ms** | `bash scripts/bench-ocean.sh` |
| Terrain chunk build | **0.54 ms** p50 | `bash scripts/bench-chunk.sh` |
| Ocean transform, 128² | 4.93 ms | same |
| NPCs, 8 | **0.076 ms** per frame | `bash scripts/bench-ai.sh 8` |
| NPCs, 32 | 0.261 ms per frame | `bash scripts/bench-ai.sh 32` |
| Terrain ↔ physics agreement | 0.11 m | stream test, `feetError` |
| Rust ↔ TypeScript parity | 5.95 × 10⁻⁵ | `__APEX.parity()` in the console |
| Reconciliation residual | 2.5 × 10⁻⁷ m | `__APEX.net()` with `?net=1` |
| Cold start | 1.7 s desktop | profiler HUD, `boot` |
| Rust tests | 23 | CI, or `cargo test` |
| TypeScript tests | 105 | `npm test` |
| Browser integration tests | 29 | `npm run test:browser` (needs Chrome) |
| Mission progression | 5 | `npm run test:progression` — passes in CI; slow on a software rasteriser |
| Resilience | 8 | `npm run test:resilience` — blocked storage, missing WASM, no WebGL |

---

## What it does not

| Not done | Why |
| :--- | :--- |
| **Frame rate on real hardware** | There is no GPU in the build environment. Every run reports `No available adapters` and renders through SwiftShader, a software rasteriser. Frame rate here says nothing about a real device, so it is not claimed. |
| GPU compute ocean | A compute path cannot be written, executed or compared here. Shipping unverified compute would break the sea on exactly the machines that have WebGPU — see DECISIONS D14. |
| Per-instance culling | `@three.ez/instanced-mesh` throws under the node renderer, which it predates. Stock `InstancedMesh` costs nothing to submit 630 instances — see D13. |
| A hosted shard | The netcode is a loopback harness: two cores in one process with simulated latency. The transport is an interface with one implementation. |
| Delta world sync | Only the loopback exists; nothing is persisted across a network. |
| Vegetation assets | Scatter uses generated conifers. There is no CC0 model pipeline yet. |
| "The world feels authored" | A judgement, not a number. What is measurable — alert states changing with proximity, the director's tension moving with behaviour, missions advancing on triggers — is measured. The rest is a playtest. |

---

## How to run it

```bash
npm install
npm run dev            # http://localhost:5173/play.html
npm run build          # dist/, both entry points
npm run typecheck
npm run build:wasm     # needs a Rust toolchain; CI does this otherwise
```

The WASM core is optional. Without it the game boots on the TypeScript mirror — same behaviour, slower terrain. CI builds and ships the real module.

| URL | What you get |
| :--- | :--- |
| `/` | landing page |
| `/play.html` | the game |
| `/play.html?quality=high` | 2048 shadows, bloom, 100 K particles, 128² FFT |
| `/play.html?net=1` | netcode harness, residual and lead in the HUD |
| `/play.html?backend=webgl2` | force the WebGL2 path when a GPU backend misbehaves |
| `/play.html?motion=off` | reduce motion: no camera shake, no hit-stop |

If the GPU path fails, the page reloads itself once onto `?backend=webgl2`. If both paths fail, the overlay prints the raw error and offers a reload. `__APEX.degraded()` in the console lists any system that was skipped.

---

## How to check a claim

Every figure in this repository has a route to it, and none of them require trusting the prose.

| Route | Command |
| :--- | :--- |
| Types and build | `npm run typecheck && npm run build` |
| Rust tests | `cargo test --manifest-path crates/Cargo.toml` |
| TypeScript tests | `npm test` |
| Boot, streaming, physics, HUD, persistence | `npm run build && npm run test:browser` |
| Ocean cost | `bash scripts/bench-ocean.sh` |
| Chunk build cost | `bash scripts/bench-chunk.sh` |
| AI cost | `bash scripts/bench-ai.sh 8` |
| Runtime metrics | open `/play.html`, read the HUD, or `__APEX.report()` in the console |
| Streaming and physics agreement | `node scripts/stream-test.mjs` |
| Determinism | `__APEX.parity()` — replays a 600-tick tape through both cores |

---

## Where the reasoning lives

| Document | What it holds |
| :--- | :--- |
| [BLUEPRINT.md](BLUEPRINT.md) | the architecture of record |
| [MASTER_PROMPT.md](MASTER_PROMPT.md) | the instruction the build was executed against |
| [ROADMAP.md](ROADMAP.md) | eight batches, their exit metrics, and what changed |
| [PROGRESS.md](PROGRESS.md) | a dated log of what was built and what broke |
| [METRICS.md](METRICS.md) | every gate, every number, every caveat |
| [DECISIONS.md](DECISIONS.md) | fifteen decisions, each with the alternative it beat |
| [AUDIT.md](AUDIT.md) | what a read-through found and fixed |
| [MINING.md](MINING.md) | 204 repositories scanned: taken, queued, rejected |
| [REPOS.md](REPOS.md) | every upstream dependency, verified |
| [ABI.md](ABI.md) | the simulation and worker interfaces |

---

## The honest summary

The systems are real and they are measured. The frame-rate gate is not met because it cannot be tested here, and that is stated everywhere it is relevant rather than buried. Two effects that appeared to fail their own 1 ms budget — the ocean and the AI — turned out to be the measurement, not the code, and both now have benchmarks that can disagree with the HUD.

What is left is what needs hardware: a GPU for frame rate, a server for a shard, an artist for vegetation.

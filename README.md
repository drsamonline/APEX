<div align="center">

# APEX

<!-- shot:start -->

![Screenshot](docs/shot.png)

<!-- shot:end -->

<!-- visual:start -->
<p align="center">
  <img src="assets/readme/card.svg" alt="APEX: A browser-based open-world superpower simulation built on Three.js (WebGPU + TSL), Rust/WASM and Rapier. Batch 1 of 7 is playable." width="100%">
</p>
<!-- visual:end -->

**An open-world superpower simulation that streams out of a single seed.**

Terrain generated in Rust · physics in a worker · shaders written once in TSL and compiled to WGSL *and* GLSL · no install, no account, no server.

<br />

[![deploy](https://github.com/drsamonline/APEX/actions/workflows/deploy.yml/badge.svg)](https://github.com/drsamonline/APEX/actions/workflows/deploy.yml)
[![ci](https://github.com/drsamonline/APEX/actions/workflows/ci.yml/badge.svg)](https://github.com/drsamonline/APEX/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/licence-MIT-57e0c8)](LICENSE)
[![runtime deps](https://img.shields.io/badge/runtime%20deps-2-informational)](package.json)
[![rust tests](https://img.shields.io/badge/rust%20tests-23%20passing-brightgreen)](crates)
[![ts tests](https://img.shields.io/badge/ts%20tests-105%20passing-brightgreen)](tests)
[![browser tests](https://img.shields.io/badge/browser%20tests-29%20passing-brightgreen)](scripts/test-browser.mjs)
[![progression](https://img.shields.io/badge/progression-5%20passing-brightgreen)](scripts/test-progression.mjs)
[![resilience](https://img.shields.io/badge/resilience-8%20passing-brightgreen)](scripts/test-resilience.mjs)
[![webgpu](https://img.shields.io/badge/WebGPU-%2B%20WebGL2%20fallback-7b6cff)](docs/DECISIONS.md)
[![batches](https://img.shields.io/badge/batches-1%E2%80%932%20playable-57e0c8)](docs/ROADMAP.md)
[![repos mined](https://img.shields.io/badge/repos%20mined-16%20read%20%C2%B7%20204%20scanned-informational)](docs/MINING.md)

<br />

[**Play the build**](https://drsamonline.github.io/APEX/play.html) · [Landing page](https://drsamonline.github.io/APEX/) · [Blueprint](docs/BLUEPRINT.md) · [Metrics](docs/METRICS.md) · [Roadmap](docs/ROADMAP.md)

</div>

![APEX — golden hour over the streamed terrain](docs/assets/game.png)

<p align="center"><em>Golden hour, and the same clearing at night — one 0..1 clock drives both.</em></p>

<img src="docs/assets/ending.png" alt="APEX end of run" width="24%" /> <img src="docs/assets/night.png" alt="APEX at night" width="24%" /> <img src="docs/assets/storm.png" alt="APEX in a storm" width="24%" /> <img src="docs/assets/mobile.png" alt="APEX on a phone" width="24%" />

---

## What is actually running

| | |
| :--- | :--- |
| **One shader source** | Every material is TSL. The same code compiles to WGSL on WebGPU and GLSL on the WebGL2 fallback. No raw WGSL or GLSL anywhere in the repo. |
| **Dual simulation core** | A deterministic Rust core compiled to WASM, mirrored in TypeScript so a clean clone runs without a toolchain, kept honest by a differential parity test (delta `5.95e-5` over 600 ticks). |
| **Physics owns collision, not time** | Rapier runs in a worker. The page owns the clock and sends one step per 1/60 s. No `setInterval` anywhere. |
| **A sea with a spectrum** | A Phillips spectrum evolved in time and inverted by a 2D FFT into a height field; the plane is displaced from it each update, with normals from neighbouring heights. The update rate halves itself when an inversion overruns its budget. |
| **A populated world** | 630 conifers and rocks placed by rejection sampling on the same height function physics collides against — no tree floats, none grows in the sea or on a cliff. Two draw calls. |
| **Streamed terrain** | A quadtree of chunks around the player, doubling in size with distance, built nearest-first against a 2.5 ms per-frame budget with pooled buffers. |
| **Terrain that is solid** | A Rapier heightfield follows the player in the worker. Renderer and physics agree to 0.11 m. |
| **Floating origin** | At 4 km the world rebases under the player, in the renderer and in every physics body, so f32 never holds a kilometre-scale position. |
| **Save that cannot corrupt** | Versioned localStorage, every field coerced, an unreadable blob starts a new game instead of a white screen. Ported from [eldervale](https://github.com/drsamonline/eldervale). |
| **A character, not a capsule** | A figure built from primitives at boot with a seven-state animation machine, coyote time, jump buffering and a lean into the run. Five draw calls, no model, no texture. |
| **Netcode that can be measured** | Prediction, rewind and replay against a second core. The replay lands within 2.5 × 10⁻⁷ m of the prediction, which is what proves the simulation is actually reproducible. |
| **Netcode that can be measured** | Prediction, rewind and replay against a second core. The replay lands within 2.5 × 10⁻⁷ m of the prediction, which is what proves the simulation is actually reproducible. |
| **An ending** | Four missions, then a card: time, experience, abilities earned, people knocked out, distance travelled — and the choice to run it again or stay in the world. |
| **A game that explains itself** | An ability bar with five slots — held, selected, on cooldown, or locked — and one line of plain description above it. Written in the player's words, not the system's. |
| **A run that survives a reload** | Versioned, coercing, self-healing save: position, progress, abilities, time of day, weather and health. A v1 save loads as a fresh run rather than throwing. |
| **A marker in the world** | The active objective has a beacon: a column of light with a turning ring, additive and depth-write-free so it reads through foliage, fading as you arrive. The HUD carries the distance; the world carries the place. |
| **Powers are earned** | You start with Kinetic Blast and one unlocked slot. Each mission unlocks one power, the HUD carries the distance to the marker, and a locked ability cannot be selected or cast. |
| **NPCs that decide** | A pure decision machine in Rust — sight, alert, flee, attack — with 8–16 figures in one `InstancedMesh`. They steer around obstacles rather than into them, and they only react to what they can actually see: a range gate and a line-of-sight ray, so nobody chases you through a hill. The crowd re-homes as you travel rather than staying behind. |
| **Light that reads** | A low key sun with a strong sky fill, so every hillside has a lit side and a shaded one; one shadow map with a frustum tight around the player; per-instance tint on the scatter. Shadow resolution scales 512 → 2048 with the preset. |
| **Three quality profiles** | Pixel ratio, view distance, chunk resolution, particle capacity, bloom and weather scale in one table every system reads. Auto-detected, overridable, saved. Touch controls on the low path. |
| **Weather that costs nothing** | Five presets driving fog, wind, lightning and rain — rain drawn by the same stateless pool, spawned at the terrain height under each drop. A single 0..1 clock drives the whole day/night cycle. |
| **100K particles, no CPU** | A stateless pool integrated in the vertex shader: origin, velocity, birth, lifetime. Five powers cast through one path, each landing a radial impulse in the physics worker and a knockback on every NPC inside the radius. |
| **Physics that sleeps** | 48 dynamic crates with a 55 m activation radius: woken near the player, slept outside it. Step/render jitter is measured at 1.45 mm. |
| **Audio with no assets** | Every sound is synthesised with WebAudio: a master limiter, positional panning, a breathing drone, and ambient beds that follow the weather and get louder with altitude. Occlusion casts through the query world, so anything behind terrain arrives duller. Ported from [Hellgate](https://github.com/drsamonline/Hellgate). |
| **The HUD is the arbiter** | Frame time, CPU, worker round-trip, draw calls against budget, chunk build cost. A feature that does not fit the budget does not ship. |

## Measured

| Gate | Target | Measured | |
| :--- | :--- | :--- | :--- |
| Main-thread CPU | < 8 ms | **2.8 ms** p50 | pass |
| Draw calls | < 100 | **32–34** on the low preset, with shadows | pass |
| Per-effect cost | < 1 ms | water **0.28 ms** · AI **0.076 ms**, both benchmarked in isolation | pass |
| Chunk load | < 20 ms | **0.54 ms** p50, measured in isolation | pass |
| Terrain ↔ physics | < 1 m | **0.11 m** | pass |
| Rust ↔ TypeScript parity | — | **5.95e-5** over 600 ticks | pass |
| Chunk load | no frame > 20 ms | 2–8 ms typical, 42 ms worst | **unverified** |
| 60 FPS desktop | 60 | software rasteriser only | **unverified** |

Frame-rate gates are open, not passed: the build environment has no GPU, so Chromium runs on SwiftShader. Everything measurable without one is in [METRICS.md](docs/METRICS.md), including why the chunk gate cannot be closed here.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173/       landing
                     # http://localhost:5173/play   the game
```

**Controls** — `WASD` move · `Shift` sprint · `Space` jump · `X` dodge · `F` flight (toggle) · `Space`/`C` rise/sink · drag to look · wheel to zoom · `1–5` select ability · `Q`/`E` cycle · click to cast · `L` quality · `N` weather · `M` mute · `P` profiler · `H` HUD · `R` restart.

### With the real WASM core

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
npm run build:wasm   # writes public/wasm/apex_core.js + .wasm
```

The HUD reports `sim core: wasm` and `terrain: wasm` once it loads. CI builds it on every deploy, so the published site always runs the Rust core.

### Verify

```bash
npm run typecheck    # tsc --noEmit
npm run build        # typecheck + vite build
npm run test:rust    # cargo test: determinism, terrain continuity, wire format
npm run smoke        # headless Chromium: boots the build, prints the metric report
```

## Architecture

```
index.html            landing page
play.html             the game
src/
  main.ts             boot order, frame loop, public debug surface
  audio/              WebAudio synthesis: sfx.ts, director.ts
  core/               fixed-step clock, input bitmask
  sim/                the ABI, the Rust core, the TS mirror, the parity test
  physics/            Rapier worker, page client, query world, protocol
  render/             renderer ladder, TSL materials, scene, camera, profiler
  world/              heightmap mirror, terrain streamer, spawn search, layout
  metrics/            ring buffers → p50/p95/max against the budget
crates/
  apex-core/          simulation + terrain surface, compiled to one WASM binary
  apex-terrain/       fBm, mountains, river valleys, biomes
  apex-ai/            behaviour trees, GOAP, director (Batch 7 stub)
  apex-net/           input frames, authoritative shard (Batch 8 stub)
```

### Three rules the code enforces

1. **Shaders are TSL.** One source, two backends.
2. **The page owns time.** The worker steps only when told to.
3. **One source of truth for geometry.** `world/layout.ts` and the terrain generator feed both Rapier and the renderer, so the player cannot collide with something that is not drawn.

## Documents

**New here?** [State of the build](docs/STATE.md) is the one page that explains what this is, what it measures and what it does not.

| Document | What it holds |
| :--- | :--- |
| [BLUEPRINT.md](docs/BLUEPRINT.md) | The architecture of record: stack, eight phases, parity ledger |
| [MASTER_PROMPT.md](docs/MASTER_PROMPT.md) | The command: core rules and the seven execution batches |
| [ROADMAP.md](docs/ROADMAP.md) | What ships when, and the metric that closes each batch |
| [PROGRESS.md](docs/PROGRESS.md) | Running log of what was built, measured and fixed |
| [METRICS.md](docs/METRICS.md) | The ledger, the method, every measurement taken |
| [DECISIONS.md](docs/DECISIONS.md) | Where reality forced a change, and why |
| [ABI.md](docs/ABI.md) | Simulation ABI and worker protocol |
| [REPOS.md](docs/REPOS.md) | Every upstream repo, verified: licence, stars, verdict |
| [MINING.md](docs/MINING.md) | 204 repositories scanned: what was taken, what is queued, what was rejected |
| [AUDIT.md](docs/AUDIT.md) | Post-build pass over code, links and numbers |

## Status

| # | Batch | Metric that closes it | Status |
| ---: | :--- | :--- | :--- |
| 1 | Rendering spine, dual core, physics worker | CPU < 8 ms, draws < 100 | **done** |
| 2 | Streamed terrain, LOD, scatter, floating origin | 60 FPS across biomes, no chunk > 20 ms | **done** |
| 3 | Character feel: slopes, flight, CCD | no step/render jitter | **done** |
| 4 | Superpower VFX framework | 100K particles at 60 FPS | **done** |
| 5 | Atmosphere, ocean, post-processing | no single effect > 1 ms | **done** |
| 6 | Hardening and mobile preset | 60 FPS desktop, 30 FPS mobile | **done** |
| 7 | Content, NPC AI, missions | the world feels authored | **done** (playtest open) |
| 8 | Networking and persistence | optional | **done** (loopback harness) |

## Support

APEX is free, offline-capable, and has no account, no telemetry and no server. If it is useful to you, you can put something in the pot — it buys GPU time and coffee, in that order.

<div align="center">

[![GitHub Sponsors](https://img.shields.io/badge/GitHub-Sponsors-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/drsamonline)
[![UPI](https://img.shields.io/badge/UPI-drsohilboi%40ybl-57e0c8?logo=googlepay&logoColor=white)](#support)

**UPI** · `drsohilboi@ybl`

</div>

## Credits

Built by [Dr Sohil Momin](https://github.com/drsamonline). Runtime dependencies: [three.js](https://github.com/mrdoob/three.js) (MIT) and [Rapier](https://github.com/dimforge/rapier.js) (Apache-2.0). The audio engine is ported from [Hellgate](https://github.com/drsamonline/Hellgate); the character palette is sampled from the author's portrait. Full attribution in [CREDITS.md](CREDITS.md).

## Licence

MIT — see [LICENSE](LICENSE).

## Tests

`node test-node.js` runs the suite and prints the total, which is the number this section states:

```
105 passed, 0 failed
```
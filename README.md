# APEX

A browser-based open-world superpower simulation built on Three.js (WebGPU + TSL), Rust/WASM and Rapier. **Batches 1 and 2 are playable: a streamed, procedurally generated world you can walk and fly across.**

The target is not photorealism. It is systemic depth and responsiveness inside a 16.67 ms frame budget, on desktop and mobile, with no install.

---

## What runs today

- **Fixed-timestep simulation.** 60 Hz sim, display-rate rendering, interpolation factor exposed. Simulation never reads a clock of its own.
- **Dual simulation core.** Rust → WASM (`crates/apex-core`) with a TypeScript mirror that is behaviourally identical, so a clean clone runs with no Rust toolchain.
- **Physics in a Web Worker.** Rapier kinematic character controller, one step per tick, page-owned clock, backpressure instead of queue growth.
- **Renderer capability ladder.** WebGPU node renderer with reversed depth buffer → same node renderer forced onto WebGL2 → classic WebGLRenderer.
- **TSL ground material.** One shader source, compiled to WGSL and GLSL. No raw WGSL or GLSL anywhere in the project.
- **Profiler HUD.** FPS, frame time, main-thread CPU, sim tick cost, worker RTT, draw calls against budget, triangles, steps per frame.
- **44 colliders, 7 draw calls.** Obstacle layout is generated once from a seed and consumed by both physics and rendering, so geometry can never disagree.
- **Streamed terrain.** A quadtree of chunks around the player, built nearest-first against a 2.5 ms per-frame budget, with LOD, aprons over the seams, and analytic normals. Deterministic from a seed, so a chunk can be thrown away and regenerated identically.
- **Terrain that is solid.** A Rapier heightfield follows the player in the worker; terrain and physics agree to within 0.34 m.
- **Floating origin.** At 4 km the world rebases under the player, in the renderer and in every physics body, so f32 never has to represent a kilometre-scale position.

Stubbed and ready for their batch: terrain streaming (2), instanced scatter (2), ability schema (4), atmosphere (5), NPC cognition (7), missions (7), networking (8).

---

## Run it

```bash
npm install
npm run dev          # http://localhost:5173
```

Controls: **WASD** move · **Space** jump · **Shift** sprint · **F** flight · **C** descend · **drag** look · **P** profiler · **R** reset.

### With the real WASM core

The Rust crate is the production core; the TypeScript mirror is the fallback. To build it locally:

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
npm run build:wasm   # writes public/wasm/apex_core.js + .wasm
npm run dev
```

The HUD reports `sim core: wasm` once it loads. CI builds it on every deploy, so the published site always runs the Rust core.

### Verify

```bash
npm run typecheck    # tsc --noEmit
npm run build        # typecheck + vite build
npm run test:rust    # cargo test: determinism, state shape, jump gating
npm run smoke        # headless Chromium: boots the build, prints the metric report
```

### Publishing

`.github/workflows/deploy.yml` runs on every push to `main`: Rust tests, WASM build, typecheck, Vite build, then a Pages deploy. The published site always runs the **Rust** core, because CI builds it before bundling.

Pages needs switching on once, by you: **Settings → Pages → Source: GitHub Actions**. The workflow token cannot create the site, so until that click happens the build goes green and the deploy step is skipped.

---

## Architecture

```
index.html
src/
  main.ts               boot order, frame loop, public debug surface
  core/
    clock.ts            fixed-step accumulator, spiral-of-death clamp
    input.ts            key bitmask + pointer-lock look
  sim/
    types.ts            the ABI: input bits, state bits, state block layout
    ts-core.ts          TypeScript mirror of the Rust core
    wasm-core.ts        loader; returns null (never throws) when unbuilt
    parity.ts           differential test, Rust vs TypeScript, same tape
  physics/
    physics.worker.ts   Rapier world + character controller, one step per tick
    client.ts           page handle, in-flight cap, RTT tracking
    query-world.ts      collider-only world for synchronous raycasts
    constants.ts        capsule dimensions shared by both sides
  render/
    renderer.ts         capability ladder + per-frame draw-call reader
    materials.ts        TSL ground material with a standard-material fallback
    scene.ts            sky dome, ground, instanced obstacles, player
    camera.ts           third-person rig, spring damping, collision pull-in
    profiler.ts         the HUD
  world/
    rng.ts              xorshift32, matches the Rust generator
    layout.ts           deterministic obstacle layout — one source of truth
  metrics/collector.ts  ring buffers → p50/p95/max against the budget
crates/
  apex-core/            the simulation (Batch 1)
  apex-terrain/         heightmap, erosion, biomes (Batch 2 stub)
  apex-ai/              behaviour trees, GOAP, director (Batch 7 stub)
  apex-net/             input frames, authoritative shard (Batch 8 stub)
```

### Three rules the code enforces

1. **Shaders are TSL.** One source compiles to WGSL and GLSL. The WebGL2 fallback runs the same materials at lower budgets, not different ones.
2. **The page owns time.** The worker steps only when the page says so, at 1/60 s. No `setInterval`, no internal accumulator.
3. **One source of truth for geometry.** `world/layout.ts` feeds both Rapier colliders and rendered meshes. The player cannot collide with something that is not drawn.

## Project documents

| Document | What it holds |
| :--- | :--- |
| [docs/BLUEPRINT.md](docs/BLUEPRINT.md) | The architecture of record: stack, eight phases, parity ledger |
| [docs/MASTER_PROMPT.md](docs/MASTER_PROMPT.md) | The command: core rules and the seven execution batches |
| [docs/ROADMAP.md](docs/ROADMAP.md) | What ships when, batch by batch, with the metric that closes each |
| [docs/PROGRESS.md](docs/PROGRESS.md) | Running log of what was built, measured and fixed |
| [docs/METRICS.md](docs/METRICS.md) | The ledger, the method, and every measurement taken |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Where reality forced a change, and why |
| [docs/ABI.md](docs/ABI.md) | Simulation ABI and worker protocol |
| [docs/REPOS.md](docs/REPOS.md) | Every upstream repo, verified: licence, stars, verdict |

---

## Batch 1 metrics

Measured in headless Chromium with SwiftShader (software rasterisation), so frame rate is not representative of a real GPU. The numbers that do not depend on the GPU are the meaningful ones.

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Main-thread CPU | < 8 ms | 2.8 ms p50 with the WASM core | **pass** (software-rendered upper bound) |
| Draw calls, desktop | < 100 | 16–24 with terrain | **pass** |
| 60 FPS desktop | 60 | not measurable in software raster | **unverified** |
| WASM core live in browser | — | `core: wasm`, parity delta 5.95e-5 | **verified** |
| Chunk load | no frame > 20 ms | 2–8 ms typical, 42 ms worst | **unverified** — see METRICS |
| Terrain/physics agreement | < 1 m | 0.03–0.34 m | **pass** |

Full ledger and the method: [docs/METRICS.md](docs/METRICS.md).

---

## Licence

MIT for this code. Bundled dependencies keep their own licences; asset sources are CC0. See [CREDITS.md](CREDITS.md).

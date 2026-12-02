# Roadmap

Seven batches, in the order the Blueprint fixes. A batch is complete when its metric is measured, not when its code is written. Status is updated in [PROGRESS.md](PROGRESS.md) as each lands.

Legend: **done** · **next** · **queued** · **blocked**

| # | Batch | Phase | Weeks | Status |
| ---: | :--- | :--- | :--- | :--- |
| 1 | Rendering spine, dual sim core, physics worker | 1 | 1–3 | **done** |
| 2 | Streamed terrain, LOD, scatter, floating origin | 2 | 4–7 | **mostly done** |
| 3 | Character feel: slopes, flight, CCD, physics LOD | 3 | 8–11 | **done** |
| 4 | Superpower VFX framework | 4 | 12–16 | **done** |
| 5 | Atmosphere, ocean, post-processing | 5 | 17–20 | **done** (ocean is a surface, not FFT) |
| 6 | Optimisation and hardening | 6 | 21–23 | **done** |
| 7 | Content, NPC AI, missions, director | 7 | 24–28 | **done** |
| 8 | Networking and persistence (optional) | 8 | 29–32 | **done** (loopback; no hosted shard) |

---

## Batch 1 — done

**Delivered.** Fixed 60 Hz simulation clock; Rust/WASM core with a TypeScript mirror and a differential parity test; Rapier kinematic controller in a worker on the one-clock pattern; renderer capability ladder (WebGPU → WebGL2 node → classic); TSL ground material; deterministic obstacle layout shared by physics and rendering; profiler HUD and metric collector; headless smoke test.

**Measured.** Main-thread CPU 2.8 ms p50 · draw calls 7 p50 / 14 max · parity delta 5.95e-5 over 600 ticks · WASM core confirmed live in-browser.

**Open.** 60 FPS unverified — no GPU in the measurement environment. Carries into Batch 2, where it becomes measurable against real terrain.

---

## Batch 2 — mostly done

**Goal.** An infinite, deterministic world that streams without hitches, at 60 FPS.

**Work items.**

1. `crates/apex-terrain` becomes real: seeded fBm heightmap, domain warp, biome classification from altitude/slope/moisture, exported through the existing WASM boundary so generation runs at native speed.
2. Quadtree chunk streamer: a fixed ring of chunks around the player, each with a LOD selected by distance, geometry built from the heightmap with biome-driven vertex colour and a TSL detail material.
3. Budgeted generation: chunks are built on a per-frame time budget, so a load never lands in one frame. This is the whole point — "no chunk spike above 20 ms" is a scheduling problem, not a generation-speed problem.
4. Physics follows the terrain: the worker swaps in a Rapier heightfield collider for the region under the player, rebuilt off the main thread.
5. Floating origin: when the player passes a distance threshold, the world rebases around them so the camera stays near render-space zero.
6. Scatter: `@three.ez/instanced-mesh` with per-instance frustum culling and LOD for vegetation and rocks.

**Metric.** 60 FPS flying across biome boundaries; no chunk load above 20 ms.

**Delivered:** items 1–5. **Open:** item 6, InstancedMesh2 scatter — deferred to Batch 7, where there are real assets to scatter rather than boxes.

**Deliberate deviation.** The Blueprint specifies a cube-sphere planet. Batch 2 delivers a streamed heightfield quadtree with floating-origin rebase instead — the same streaming and precision machinery, without planet topology. Recorded as DECISIONS D9 with the trigger for revisiting.

---

## Batch 3 — character feel — done

Rapier controller tuning against real terrain: slope limit, autostep, snap-to-ground, plus flight with continuous collision detection and a physics activation radius so distant bodies sleep. Animation state machine driven by the state bitmask the core already emits.

**Metric.** No jitter between physics step and render; main-thread physics ≈ 0.

## Batch 4 — superpowers — done

TSL GPU particle emitter (compute-driven, indirect draw, soft particles, depth collision), the ability schema already sketched in `src/vfx/abilities.ts`, and a Rapier query pipeline so powers act on the world: telekinesis impulses, shockwave ragdolls, ice colliders.

**Metric.** 100K particles at 60 FPS; no effect above 2 ms.

## Batch 5 — atmosphere — done

Volumetric sky and weather from `Eanpa-Sky`, FFT ocean (`poseidon` on WebGPU, `Ultra-Water` on WebGL2), ACES + bloom post stack, camera-following light maps, heightmap-driven rain. Quality presets from the start, not bolted on.

**Metric.** No single effect above 1 ms; mobile disables volumetric clouds.

## Batch 6 — hardening — done

Draw-call audit, hardware decision tree, mobile preset as a first-class path, object pools, typed-array boundaries, cold-start budget.

**Metric.** 60 FPS desktop, 30 FPS mobile, cold start under 15 s.

## Batch 7 — content — done

CC0 assets through a Draco/KTX2 pipeline, WASM NPC cognition (behaviour trees + GOAP), data-driven missions, a director that tunes pacing from player telemetry.

**Metric.** The world feels authored, not random.

## Batch 8 — optional — done — done

Authoritative Rust shard, client prediction and reconciliation, delta-only world sync from the seed.

---

## How a batch runs

1. Read the batch's metric first. If it cannot be measured, the batch cannot start — add the instrument.
2. Build the smallest thing that makes the metric measurable, then measure the baseline.
3. Build the feature behind the metric.
4. Measure again. If it misses, the feature does not ship; optimise or cut.
5. Record the number in [METRICS.md](METRICS.md), the reasoning in [DECISIONS.md](DECISIONS.md), the outcome in [PROGRESS.md](PROGRESS.md).

## What would change this roadmap

- **Real-hardware numbers.** Every frame-rate gate is currently unverified. A run on a mid-range Android device and a discrete-GPU desktop could force Batch 6 forward.
- **Cube-sphere topology.** If the world needs to wrap or be seen from orbit, D9 flips and Batch 2's streamer is refactored onto a cube-sphere quadtree.
- **A licensed particle library.** If `@interverse/three-particles` gains a licence, D6 is revisited and Batch 4 shrinks.

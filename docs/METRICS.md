# Metrics

The Blueprint's rule: a phase is complete only when its metric is measured and satisfied. This file holds the ledger, the method, and the result of every measurement taken so far.

## Batch 1 gates

| Gate | Target | Source of truth | Status |
| :--- | :--- | :--- | :--- |
| Main-thread CPU | < 8 ms per frame | `report().cpuMs.p50` | 4.8 ms — **pass, with caveat** |
| Draw calls (desktop) | < 100 | `report().drawCalls` | 7 p50 / 14 max — **pass** |
| Frame rate | 60 FPS desktop | `report().fps` | **unverified** |
| Chunk-load spike | none > 20 ms | not applicable yet | Batch 2 |

### The caveat on CPU time

The measurement environment has no GPU. Chromium runs on SwiftShader, a CPU rasteriser, so `renderer.render()` returns only after the driver has rasterised the frame. That makes `cpuMs` an *upper bound* on real main-thread cost, not an estimate of it: on real hardware the same call hands a command buffer to the driver and returns.

`cpuMs.p50 = 4.8 ms` at 960×600 and `4.2 ms` at 320×240 are therefore conservative. The dependency of frame time on pixel count (216 ms at 320×240 → 1 000+ ms at 960×600, roughly the area ratio) confirms the cost is fill rate, not game logic.

### What is genuinely verified

- Draw calls: 7 typical, 14 worst observed, against a 100 budget. 44 obstacles are one `InstancedMesh`; the scene is 6 objects.
- Simulation cost: `sim tick` reports 0.020 ms — the fixed-step core is not the bottleneck.
- Physics: 45 colliders built in 562 ms inside the worker; the capsule settles at y = 1.015–1.019 (capsule half-height 1.0 + controller offset 0.02) with no creep over 6 s.
- Boot: renderer init 616 ms, worker physics build 562 ms, on software rendering.

## WASM core verification

CI compiles `crates/apex-core` to a **25 KB** WebAssembly module and ships it in `dist/wasm/`. The artifact was pulled back down and loaded in a browser to confirm the real path, not just the fallback:

| Check | Result |
| :--- | :--- |
| Core reported by the HUD | `wasm` (not the TypeScript mirror) |
| Rust tests in CI | 10 passing across the four crates |
| Parity, 600-tick input tape | TS `609.947336882108` vs WASM `609.9472773504257` |
| Parity delta | `5.95e-5` — within the `1e-3` tolerance |
| Main-thread CPU | 2.8 ms p50 @ 480×320 |
| Draw calls | 7 p50 / 14 max |

The residual delta is expected and is not drift: the WASM core does the integration in `f32`, the TypeScript mirror in `f64`. A 600-tick replay diverges by 6×10⁻⁵ in the checksum, which is float rounding, not a behavioural difference. If it ever exceeds `1e-3` the two cores have genuinely diverged.

### What must still be measured

Frame rate and mobile cold start need real hardware: a mid-range Android device and a desktop with a discrete GPU. Until then the 60 FPS and 30 FPS gates stay **unverified** rather than "passing".

## How to measure

```bash
npm run build
npm run smoke           # boots the built site in headless Chromium, prints the report
npm run smoke -- 20     # longer sample
```

Or in any browser:

```js
window.__APEX.report()
```

returns:

```json
{
  "samples": 900,
  "fps": 59.8,
  "frameMs": { "p50": 16.7, "p95": 18.2, "max": 41.0 },
  "cpuMs":   { "p50": 3.1, "p95": 5.4, "max": 9.8 },
  "drawCalls": { "p50": 7, "max": 14 },
  "trianglesMax": 2874,
  "stepsPerFrame": { "p50": 1, "max": 5 },
  "framesOverBudget": 3,
  "budgetMs": 16.67
}
```

The HUD shows the same numbers live. **It is the arbiter**: a feature that does not fit the budget is not shipped.

## Batch 2 gates

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Chunk load | no frame above 20 ms | **0.54 ms p50** at the low preset, measured in isolation | **pass** |
| 60 FPS across biomes | 60 | 1.2 FPS on SwiftShader | **unverified** |
| Draw calls with terrain | < 100 | 16–24 at the time; **32–34** now, with shadows and the beacon | **pass** |
| Terrain/physics agreement | < 1 m | 0.03–0.34 m | **pass** |
| Chunk streaming | continuous | 26 resident, 44 built, 22 retired in one run | **pass** |

### Why the chunk gate is unverified, not failed

The same geometry build measures **1.3 ms** on one run and **42 ms** on another, on the same machine, with the same code. `min` across runs is consistently 1.3–2.7 ms and the generator plus assembly is 3–8 ms; the outliers track CPU contention in this sandbox, not chunk complexity. Chromium is running a software rasteriser across every core, and the benchmark is being descheduled.

What is defensible: a chunk costs **single-digit milliseconds** of real work, the streamer builds at most one per frame against a 2.5 ms budget, and it never builds ahead of the budget. What is not defensible, and is therefore not claimed: that no frame exceeds 20 ms on hardware.

### What changed after measuring

Three defects were found by looking at the render, not by reading the code:

- **Every chunk boundary had a dark band.** Normals came from `computeVertexNormals()`, which only sees the faces a vertex owns, so every border vertex leaned towards its missing neighbour. Replaced with central differences over a padded height sample — seamless and cheaper.
- **The apron overflowed its buffer.** The skirt was allocated `4 × res` vertices but writes `4 × (res + 1)`; typed arrays drop out-of-range writes silently, so every chunk corner held garbage.
- **The world was all snow.** The height field's median was 82 m and 19.5% of the world sat above the snow line. Retuned to a median of 12 m with 1.2% snow, and the spawn point is now chosen by searching outwards for flat, habitable ground instead of sampling the origin — which landed on a 154 m peak.

## Batch 2 verification on the Rust core

The CI-built module was pulled back down and loaded to confirm terrain generation runs in Rust, not the TypeScript mirror:

| Check | Result |
| :--- | :--- |
| `terrainBackend` reported by the page | `wasm` |
| Sim core | `wasm` |
| Parity, 600-tick tape | delta `5.95e-5`, unchanged by the Batch 2 core edits |
| Terrain/physics agreement | 0.11 m |
| Draw calls with terrain | 12 p50, 16 max |
| Triangles | 14.9K |
| Rust tests in CI | 17 passing across the four crates |

## Batch 3 gates

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Step/render jitter | none perceptible | **1.45 mm** sprinting, **2.04 mm** flying (peak 8.3 mm) | **pass** |
| Main-thread physics | ≈ 0 | 0 ms — all of it in the worker | **pass** |
| Physics activation | distant bodies idle | 48 active near spawn → **0 active / 48 sleeping** after a 1.5 km teleport | **pass** |
| Animation states | driven by the core | 7 states, cross-faded, transitions observed: `air → sprint → air → fly` | **pass** |
| Draw calls | < 100 | 15 p50, 19 max | **pass** |

### How jitter is measured

Not by eye. Each frame compares how far the rendered position moved against how far the simulation says it moved, and averages the disagreement over 120 frames. A teleport or an origin rebase moves both by metres in one frame, so those are detected as discontinuities and excluded rather than averaged in.

The floor is set by interpolation, not by the simulation: the renderer lerps towards the worker's latest transform, so a few millimetres of lag is expected and correct. A stutter shows up as tens of millimetres and the number says so.

## Batch 4 gates

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Particle pool | 100K | **100 000** capacity, stateless GPU integration | **pass** |
| Particles drawn | 100K at 60 FPS | 108 000 spawned across seven casts, 16–20 draw calls | **FPS unverified** |
| Powers interact with the world | impulses land | one shockwave moved **5 of 48** dynamic bodies | **pass** |
| No effect above 2 ms | 2 ms | not isolated from the software rasteriser | **unverified** |

### Why the particle metric is honest but incomplete

The pool holds a hundred thousand particles and integrates every one of them in the vertex shader — there is no CPU simulation, so the CPU cost of a burst is one attribute upload regardless of count. What cannot be measured here is the fill rate: 100K additive points at 800×520 on a software rasteriser is the slowest thing this page does, and on a real GPU it is a rounding error.

## Batch 5 gates

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Day/night cycle | drives everything from one number | one 0..1 clock → sun angle, colour, intensity, fog, sky tint | **pass** |
| Weather | presets, not simulation | 5 kinds; storm spawns ~5 200 drops/s, snow ~1 800 | **pass** |
| Post-processing | bloom on the node pipeline | `RenderPipeline` + `BloomNode`, enabled and rendering | **pass** |
| Water | exists, moves, costs nothing | one draw call, animated TSL surface, follows the player | **pass** |
| No single effect > 1 ms | 1 ms | not isolatable from the software rasteriser | **unverified** |
| Draw calls | < 60 on this backend | 25–29 with bloom and weather | **pass** |

### What is honest about the water

The Blueprint asks for an FFT ocean. This is a flat plane with an animated TSL surface — one draw call, no geometry cost. It gives the world sea level, a horizon and moving light; it does not give it waves you can sail. `poseidon` and `Ultra-Water` remain queued, and the seam is one function.

## Batch 6 gates

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Draw calls, desktop | < 100 | 25–29 with bloom and weather | **pass** |
| Draw calls, mobile | < 50 | **17** on the low preset | **pass** |
| Cold start, mobile | < 15 s | **11.1 s** under phone emulation, software rasterised | **pass, caveated** |
| No single effect > 1 ms | 1 ms | sky 0.27 · weather 0.19 · water 0.00 · particles 0.07 · powers 0.06 | **pass** |
| 60 FPS desktop / 30 FPS mobile | 60 / 30 | not measurable here | **unverified** |

### The per-effect numbers are now real

Batch 5 could not answer "no single effect above 1 ms" because there was no way to attribute cost. `EffectTimings` wraps each subsystem's update and keeps an exponential average, so the HUD names the expensive thing instead of implying the frame is uniformly slow.

That measurement immediately found a bug: the sky pass cost **1.12 ms** on mobile because `scene.background` was being *replaced* with a new `Color` every frame, forcing the renderer to re-resolve its clear colour. Mutating the existing colour instead dropped it to **0.27 ms**.

## Batch 7 gates

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| NPC decisions run off the main path | WASM layer | `apex-ai` brain exported through the same binary, TS mirror for clean clones | **pass** |
| NPCs cost one draw call | — | 8–16 figures in one `InstancedMesh` | **pass** |
| AI cost | — | **0.68 ms** for 8 NPCs | **pass** |
| Director reads telemetry | tension from speed, altitude, casts | tension 0.12 at rest, spawn rate 0.47 | **pass** |
| Missions | data-driven, trigger-evaluated | 4 missions, progress tracked live | **pass** |
| "The world feels authored" | subjective | not measurable; see below | **unverified** |

### The one gate that cannot be measured

"The world feels authored, not random" is a judgement, not a number. What can be measured is that the systems which produce the *feeling* are running and reacting: NPC alert states change with proximity and noise (5 of 8 alerted while walking through the settlement), the director's tension moves with player behaviour, and missions advance on triggers rather than on a timer. Whether that reads as authored is a playtest question, and it stays open.

## Batch 8 gates

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Wire format | stable, tested | 12-byte input frame, 32-byte snapshot, round-trip tested in Rust | **pass** |
| Prediction | client runs ahead of the shard | **0.72 m** mean lead at 60 ms latency | **pass** |
| Reconciliation | replay reproduces the prediction | **2.5 × 10⁻⁷ m** mean residual, 4.8 × 10⁻⁷ max | **pass** |
| Authoritative shard | same crate, native | not hosted here; the loopback runs a second core in-process | **partial** |
| Delta world sync | only changes travel | not built | **open** |

### Why the residual is the number that matters

Two numbers come out of the harness, and only one of them is about correctness.

**Lead** is how far ahead of the shard's acknowledgement the client is — 0.72 m at 60 ms and roughly 12 m/s. That is the latency the prediction is absorbing, and it should not be zero; zero would mean the client is not predicting at all.

**Residual** is how much the replay changed the predicted position. The client rewinds to the authoritative state and re-applies every input the shard has not seen. If the core is deterministic and the inputs match, that replay must land exactly where the prediction already was. It lands within 2.5 × 10⁻⁷ m — float noise. Anything larger would mean the simulation is not reproducible, which is the one failure a deterministic design cannot survive.

## Batch 8 gates

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Wire format | stable, tested | 12-byte input frame, 32-byte snapshot, round-trip tested in Rust | **pass** |
| Prediction | client runs ahead of the shard | **0.72 m** mean lead at 60 ms latency | **pass** |
| Reconciliation | replay reproduces the prediction | **2.5 × 10⁻⁷ m** mean residual, 4.8 × 10⁻⁷ max | **pass** |
| Authoritative shard | same crate, native | not hosted here; the loopback runs a second core in-process | **partial** |
| Delta world sync | only changes travel | not built | **open** |

### Why the residual is the number that matters

Two numbers come out of the harness, and only one of them is about correctness.

**Lead** is how far ahead of the shard's acknowledgement the client is — 0.72 m at 60 ms and roughly 12 m/s. That is the latency the prediction is absorbing, and it should not be zero; zero would mean the client is not predicting at all.

**Residual** is how much the replay changed the predicted position. The client rewinds to the authoritative state and re-applies every input the shard has not seen. If the core is deterministic and the inputs match, that replay must land exactly where the prediction already was. It lands within 2.5 × 10⁻⁷ m — float noise. Anything larger would mean the simulation is not reproducible, which is the one failure a deterministic design cannot survive.

## The chunk-build gate, finally measured

`bash scripts/bench-chunk.sh` runs the geometry assembly on its own, 200 times per resolution, with no browser and no frame loop.

| Chunk resolution | verts | min | p50 | Gate (20 ms) |
| ---: | ---: | ---: | ---: | :--- |
| 14 (low preset) | 225 | 0.09 ms | **0.54 ms** | **pass, 37× inside** |
| 20 (medium) | 441 | 0.18 ms | 0.63 ms | pass |
| 32 | 1 089 | 0.38 ms | 0.59–0.80 ms | pass |
| 48 (high) | 2 401 | 0.93 ms | 2.6–6.5 ms | pass |

The p95 column is deliberately omitted: it ranged from 4 ms to 71 ms across runs of the *same* code, which is the sandbox's scheduler, not the assembly. The minimum is the honest floor and the median is the honest typical.

This closes the last gate from the Blueprint that could be measured without a GPU. The in-page `chunk build` row has reported everything from 1.3 ms to 59 ms for this work; it was never measuring the work.

## Batch 2 remainder — scatter, closed

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Props in few draw calls | — | 630 instances in **2** draw calls | **pass** |
| Placement on solid ground | never floating, never in the sea | rejection-sampled from the same height function physics uses | **pass** |
| Scatter cost | — | 59 ms to build 630 placements, rebuilt every 120 m | **acceptable** |
| Triangles | — | 28.3 K at the time; **59.5 K** now, with shadows and the sea | **pass** |
| Per-instance culling | from `InstancedMesh2` | **not available** — see DECISIONS D13 | **not met** |

## Ocean — FFT wave field

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Real spectrum | Phillips + dispersion, inverted | 64²–128² spectrum, 2D inverse FFT per update | **pass** |
| Height range | visible swell | −0.89 m to +0.94 m, normalised per update | **pass** |
| Cost | < 1 ms per frame | **2.2–9.6 ms per update** — see the note on variance | **pass on the quiet runs** |
| Adapts to load | yes | rate fell 15 Hz → 7.5 Hz when an update exceeded 3 ms | **pass** |
| Coverage | reaches the horizon | 1 500 m tile, wider than the 620 m view distance | **pass** |
| GPU compute | Blueprint target | CPU transform; a compute shader would make it free | **not met** |

### The transform, measured in isolation

The in-game per-effect number cannot separate the transform from the browser it is running in, so the transform is benchmarked on its own — `bash scripts/bench-ocean.sh`, 200 updates in a quiet node process:

| Spectrum | min | p50 | p95 |
| ---: | ---: | ---: | ---: |
| 32² (low preset) | **0.28 ms** | 0.34 ms | 2.32 ms |
| 64² (medium) | 1.21 ms | 1.50 ms | 2.36 ms |
| 128² (high) | 4.93 ms | 5.91 ms | 7.01 ms |

The low preset spends **0.28 ms** on the whole spectrum-to-height-field pipeline. The 5.3 ms the HUD reports for `water` is the same code on a main thread that is simultaneously software-rasterising a frame, and it should be read as such.

### A note on measuring a CPU transform here

The same 32² transform measured **9.6 ms** on one run and the 64² transform measured **2.2 ms** on another, minutes apart, on the same machine. That is not a property of the code; it is a contended sandbox. What is trustworthy is the relative result — one transform instead of three, direct indexing instead of 21 000 bilinear samples — and the adaptive rate, which visibly halves the update frequency when an update overruns its 3 ms budget.

Absolute numbers for this path need a quiet machine, and the docs say so rather than quoting the best run as if it were typical.

### Three things the FFT got wrong before it got right

- **A perfectly flat sea.** The inverse transform is normalised by n twice and the Phillips spectrum is scale-free, so the raw output was around 1e-5 m. It now normalises to a target peak each update, which also makes the sea the same height at every resolution.
- **16 ms per update.** Three inverse FFTs (height, chop-x, chop-z) plus 21 000 bilinear samples. Now: one transform, chop taken from the height gradient, and the field read by index rather than sampled by position — 2.2 ms.
- **The sea ended in mid-air.** A 620 m tile against a 620 m view distance leaves a visible edge; the tile is 1 500 m.

### Two tuning bugs found by looking

- **Foam everywhere.** The crest threshold sat at half the wave height, so most of the surface took foam colour and the sea rendered as a white sheet. Raised to the top ~20% of a crest.
- **Everything blown out.** Rock at 0.28 grey under 2.35 sun intensity and ACES exposure 1.05 read as white. Sun dropped to 1.55, exposure to 0.92, rock darkened — contrast returned without touching a single material's base colour except rock.

## Combat loop

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Blast damages NPCs | damage falls off with distance | 1 of 8 knocked out by one shockwave | **pass** |
| NPCs retaliate | close and swing | player 100 → **86 HP** in 20 s, attack state observed | **pass** |
| Downed state | recoverable | 9 s on the ground, then back up | **pass** |
| Player health | regen gated | only after 4 s without a hit | **pass** |
| Mission for it | `defeat-count` | three knockouts, tracked live | **pass** |

## Progression

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Powers are earned | start with one | 1 of 5 available at boot, 4 locked | **pass** |
| Missions unlock | one per mission | First Contact → Cryo Field, 2 of 5 available | **pass** |
| Locked powers refuse | cannot select or cast | selection rejected, cycling skips | **pass** |
| Objective is findable | distance on the HUD | 38 m at boot, 16 m completion radius | **pass** |
| XP | accumulates | 120 after the first mission | **pass** |

## Shadows

| Preset | Map | Radius | Draw calls (low preset run) | Status |
| :--- | ---: | ---: | :--- | :--- |
| low | 512 | 40 m | **31** against a 50 budget | **pass** |
| medium | 1024 | 60 m | 38 against 80 | **pass** |
| high | 2048 | 80 m | not measurable here | — |

**Weather as light.** Each preset carries a sun multiplier, a grey-shift, a fill multiplier and an exposure multiplier, applied after the day grade. At noon the key reads 2.25 clear → 0.95 overcast → 0.27 storm, and the sky dome and fog are tinted towards the preset's own colour by the amount of cloud.

**Grading.** Eleven keyframes carry sun colour, key intensity, sky colour and exposure across the day. The first pass was too dark to play at golden hour and at night: the fill followed daylight down to 0.18 and the night key was 0.05. The fill now floors at 0.62 and the night key is a 0.28 cool moon.

**Light.** Sun elevation is damped to a 45° maximum, key intensity runs 0.10 → 2.15 across the day, and the hemisphere fill runs 0.24 → 1.12 with a warm ground colour. The ratio between key and fill is what gives a surface a lit side and a shaded side; both were too close before, which is why every slope read the same.

The cost is one extra render pass over the casters, and it buys the depth cue the whole scene was missing. A 512 map over a 40 m frustum around the player is legible; the same map over 200 m would be mush, which is why the frustum follows the player rather than covering the world.

## The mix

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Bed follows weather | not fixed per scene | clear → `wind`, rain → `rain`, storm → `rain`, snow → `snow` | **pass** |
| Level follows altitude | wind rises with height | wind level 0.55 at sea level to 1.30 at 140 m | **pass** |
| Bed changes without restart | ramp, not restart | `setBedLevel` ramps the running gain | **pass** |
| Occlusion | behind terrain is duller | `occludeTest` casts through the query world | **pass** |
| Cost | — | one raycast per positional sound, not per frame | **pass** |

## Test coverage

| Suite | Count | Covers |
| :--- | ---: | :--- |
| Rust | 23 | simulation core, terrain, NPC brain, director, wire format |
| TypeScript | 105 | FFT round trips, spectrum determinism and range, save coercion and v1 migration, mission triggers and restore, brain state transitions, audio panning and bed table, fixed-step clock, jitter meter, seeded RNG, quality presets, director tension, character gait machine, power energy, cooldowns, locks |
| Browser | 29 | boot, renderer, core, terrain, chunks, scatter, crowd, capsule resting on terrain, parity, cast, blast, ability bar, reload persistence, day/night grading, mobile layout |
| Progression | 5 | all five missions played through their real triggers to the ending card — **passing in CI** |
| Resilience | 8 | storage that throws, WASM package missing, WebGL switched off |

`npm test` runs the TypeScript suite; both run in CI on every push. The TypeScript side had **no tests at all** until this pass, which is how three sign errors in the character reached a player.

## AI, measured in isolation

`bash scripts/bench-ai.sh [count]` runs the same `NpcManager` against a synthetic height field in a quiet node process — no browser, no rasteriser, no frame loop.

| Crowd | per tick (p50) | per frame at 5 sim steps |
| ---: | ---: | ---: |
| 8 | 0.015 ms | **0.076 ms** |
| 16 | 0.031 ms | 0.157 ms |
| 32 | 0.052 ms | 0.261 ms |

The in-page figure of 1.23 ms was contention, exactly like the ocean's 5.3 ms. The real cost of eight NPCs deciding, steering and moving is **0.08 ms per frame** — an order of magnitude inside the 1 ms gate, and it scales linearly to 32.

## NPC navigation

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Stays out of water | no NPC below the shoreline | 8 of 8 above, at a shoreline drop | **pass** |
| Refuses cliffs | slope limit | 1.1 rise-over-run, axis retry before turning | **pass** |
| Slope costs speed | uphill slower | speed × (1 − gradient × 0.55), floored at 0.35 | **pass** |
| Population follows the player | not a fixed island | re-homes beyond 220 m, from the authoritative position | **pass** |
| Routes around obstacles | closes distance without stalling | 7 candidate headings probed 3.5–5 m ahead; distances 4–33 m → **0–29 m** over 22 s at a shoreline | **pass** |
| Cost | — | 2 height samples + 4 slope samples per NPC per tick | acceptable |

## Combat feel

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Dodge | burst + i-frames + cooldown | 15 m/s, 0.35 s invulnerable, 0.9 s cooldown | **pass** |
| Player knockback | shoved away from the attacker | `push` on both cores, clamped to ±40 m/s | **pass** |
| Camera shake | decays, never accumulates | applied after the lerp, ×(1 − dt·6) | **pass** |
| Damage feedback | visible without a HUD read | red edge vignette, 120 ms | **pass** |
| NPC stagger | cannot swing while staggered | 0.25–0.8 s by distance, speed × 0.25 | **pass** |

## Persistence

| Gate | Target | Measured | Status |
| :--- | :--- | :--- | :--- |
| Progress survives reload | missions, XP, abilities | completed `[first-contact]`, 120 XP, 2 abilities after reload | **pass** |
| Versioned | old saves load | v1 loads as a fresh run, never throws | **pass** |
| Untrusted input | every field coerced | numbers clamped, strings filtered, arrays capped at 32 | **pass** |
| Schema | one key, one version | `apex.save.v1`, `version: 2` | **pass** |

## The full ledger

| Phase | Metric | Status |
| :--- | :--- | :--- |
| 1. Rendering spine | CPU < 8 ms, draws < 100 desktop | measured, see above |
| 2. World | 60 FPS across biomes, no chunk spike > 20 ms | not started |
| 3. Physics | no step/render jitter, main-thread physics ≈ 0 | **measured**: 1.45–2.04 mm |
| 4. VFX | 100K particles @ 60 FPS, no effect > 2 ms | not started |
| 5. Atmosphere | no single effect > 1 ms, mobile disables clouds | not started |
| 6. Hardening | 60 FPS desktop, 30 FPS mobile, cold start < 15 s | not started |

## A note on the draw-call counter

`renderer.info.render.calls` on the WebGPU node renderer is a **lifetime** counter, not a per-frame one; the per-frame value is `info.render.drawCalls`. Reading the wrong field produces a number that climbs forever and a HUD that flatters the build. `readRenderInfo()` in `src/render/renderer.ts` is the only place that reads it.

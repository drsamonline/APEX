# Blueprint: Browser-Based Open-World Superpower Simulation (AAA Parity Target)

This is the architecture of record. Every decision in the codebase is traceable to a line here, or to a note in [DECISIONS.md](DECISIONS.md) explaining where reality forced a change.

## 1. Governing principle

A browser game cannot match a native AAA title in unique asset count or photorealistic fidelity. It **can** match — and in some cases exceed — AAA in systemic depth, responsiveness and creative mechanics. The target is WebGPU, WebAssembly and disciplined engineering delivering an open-world superpower simulation at **60 FPS on desktop and 30 FPS on mobile** while feeling dense, responsive and atmospheric. Every architectural decision is made against the 16.67 ms frame budget. The browser's constraints are design parameters, not obstacles.

## 2. Technology stack

| Layer | Technology | Role | Licence |
| :--- | :--- | :--- | :--- |
| Rendering core | Three.js (WebGPU + WebGL2) | Scene graph, renderer, TSL authoring | MIT |
| Shading language | TSL | Write once, compile to WGSL and GLSL | MIT |
| Heavy compute | Rust → WASM (`wasm-bindgen`) | Deterministic simulation, terrain, AI | MIT / Apache-2.0 |
| Physics | Rapier (`@dimforge/rapier3d-compat`) | Rigid bodies, character controller, queries | Apache-2.0 |
| Instancing | `@three.ez/instanced-mesh` | Per-instance culling, LOD, BVH, sorting | MIT |
| GPU particles | TSL emitter (own) | Niagara-style particle volumes | MIT |
| Volumetric sky | `SkyeShark/Eanpa-Sky` | Clouds, day/night, weather fronts | MIT |
| Ocean | `owenyuwono/poseidon` / `Humpalumps/Ultra-Water` | FFT ocean, foam, caustics | MIT |
| Terrain | `AskAlice/threejs-worldgen`, `CK42BB/procedural-landscapes-threejs` | Seeded biomes, quadtree streaming, floating origin | Apache-2.0 / MIT |
| Trees | `SkyeShark/SeedThree`, `dgreenheck/ez-tree` | Procedural species | MIT |
| Character | Rapier kinematic controller | Capsule collision, slide, step, slope | — |
| Post-processing | Three.js node pipeline | Bloom, ACES, DOF, grading | MIT |
| Assets | `ToxSam/open-source-3D-assets`, KayKit (itch.io) | CC0 props and characters | CC0 |
| Build | Vite | Bundling, WASM integration, dev server | MIT |

The Blueprint named `@interverse/three-particles` for particles; it ships no licence, so this project writes its own TSL emitter. See [REPOS.md](REPOS.md).

## 3. Phases

### Phase 1 — Rendering spine and hybrid runtime (weeks 1–3)

**Parity target:** a stable 16.67 ms budget with a WASM core and a minimal scene. No art. This phase proves the architecture.

1. Scaffold Vite + TypeScript + Rust/WASM; the crate exports `tick(dt)`.
2. Fixed-timestep loop: the page accumulates real time and calls `tick` at 60 Hz; rendering runs at display rate.
3. Renderer with a capability ladder: `navigator.gpu` → `WebGPURenderer({ reversedDepthBuffer: true })` → WebGL2. All shaders in TSL.
4. Rapier in a Web Worker running `world.step()`, with a collider-only world on the main thread for synchronous queries.
5. Profiler HUD: FPS, frame time, draw calls, worker latency.

**Hero technique:** single-clock physics worker. The page sends inputs as a single step; the worker returns transforms. No `setInterval` in the worker.

**Metric:** main-thread CPU < 8 ms; draw calls < 100 desktop.

### Phase 2 — World genesis (weeks 4–7)

**Parity target:** an infinite, deterministic world from a seed, streamed without hitches.

1. Cube-sphere quadtree terrain with a **floating origin**, so the camera stays near render-space zero and the world shifts around it.
2. WASM heightmap and erosion, with WebGPU compute terrain and a WebGL2 fallback.
3. Biome-driven scatter with `InstancedMesh2`: per-instance frustum culling, LOD, BVH raycasting.
4. Procedural trees and plants.
5. Detail materials that spend shader cost only where the player is looking.

**Metric:** 60 FPS flying across biome boundaries; no chunk load above 20 ms.

### Phase 3 — Physics and character (weeks 8–11)

**Parity target:** a controller that feels powerful at speed, in flight and under collision.

1. Rapier character controller: wall slide, slope limit, step offset, ground snap.
2. Flight and high-speed movement with continuous collision detection.
3. Physics LOD: only bodies inside an activation radius simulate; the rest sleep.
4. Animation state machine driven by a state bitmask from the WASM core.

**Metric:** no jitter between step and render; main-thread physics ≈ 0.

### Phase 4 — Superpower VFX framework (weeks 12–16)

**Parity target:** Niagara-style GPU particles that interact with the physics world.

1. Ability data schema: cooldown, cost, cast time, damage, force vector, radius, status effect — and visual parameters in the same object.
2. GPU particle system: compute physics, indirect rendering, ribbon trails, soft particles, depth collision.
3. Physics query pipeline: raycasts, shape casts, intersection tests; telekinesis impulses, shockwave ragdolls.
4. TSL node graphs per power, so the same visual compiles to WGSL and GLSL.

**Metric:** 100K particles at 60 FPS; no effect above 2 ms.

### Phase 5 — Atmosphere and cinematics (weeks 17–20)

**Parity target:** a lived-in world, not a tech demo.

1. Volumetric sky, weather fronts, lightning, day/night, quality presets.
2. Production water: FFT ocean with shore breakers, foam, caustics, buoyancy.
3. Post-processing: ACES tone mapping, bloom, volumetric light. Emissive VFX authored in HDR so they bloom.
4. Camera-following light maps instead of real lights — fake the expensive parts, spend the budget where the player notices.

**Metric:** no single effect above 1 ms; mobile disables volumetric clouds.

### Phase 6 — Optimisation and hardening (weeks 21–23)

1. Draw-call audit: under 100 desktop, under 50 mobile.
2. Hardware-specific renderer decision tree — do not assume WebGPU is always faster.
3. Mobile preset as a first-class path: shorter LOD, no volumetric clouds, half the particles.
4. Object pools and typed arrays; no allocation in the loop.

**Metric:** 60 FPS desktop, 30 FPS mobile, cold start < 15 s on mobile.

### Phase 7 — Content and world-building (weeks 24–28)

1. CC0 assets converted to glTF 2.0 with Draco and KTX2.
2. NPC AI: behaviour trees or GOAP in WASM, Rapier queries for line of sight, navmesh from the heightfield.
3. Data-driven missions and activities.
4. World events and a director that reads player behaviour and tunes pacing.

**Metric:** the world feels authored, not random; events emerge from systems.

### Phase 8 — Networking and persistence (optional, weeks 29–32)

1. Authoritative Rust shard running the same crate natively.
2. Client-side prediction and reconciliation; remote players drawn 100 ms behind and interpolated.
3. Deterministic world sync: only changes travel, because the world regenerates from a seed.

## 4. Asset pipeline

| Asset type | Source | Licence | Format |
| :--- | :--- | :--- | :--- |
| Props, vehicles, environment | `ToxSam/open-source-3D-assets` | per-asset, verify | GLB |
| Characters and animations | KayKit (`kaylousberg.itch.io`) | CC0 | GLB / FBX |
| PBR textures | Poly Haven, ambientCG | CC0 | PNG / JPG |
| Trees and vegetation | Procedural (`SeedThree`, `ez-tree`) | MIT | runtime |
| Terrain | Procedural (`threejs-worldgen`) | Apache-2.0 | runtime |
| Audio | Freesound | CC0 | OGG / WAV |

All models become glTF 2.0 with embedded PBR textures; Draco for geometry, Basis/KTX2 for textures.

## 5. The parity ledger

| AAA pillar | Browser parity move | Closeness |
| :--- | :--- | :--- |
| Dense open world | InstancedMesh2 + streaming LOD + deterministic scatter | 90% of the feeling |
| Cinematic VFX | TSL compute particles + indirect rendering | 80–90% |
| Physically based materials | WebGPU PBR + TSL + ACES + baked GI probes | 70–80% for hero assets |
| Destruction and physics | Rapier in a worker + physics LOD + sleeping | 60–70% |
| Weather and atmosphere | Raymarched clouds + heightmap rain + camera-following light maps | 75–85% |
| Audio immersion | Positional audio + raycast occlusion + physics flyby | 70–80% |

## 6. Non-negotiable metrics

| Phase | Metric |
| :--- | :--- |
| 1. Rendering spine | Main-thread CPU < 8 ms; draw calls < 100 desktop |
| 2. World | 60 FPS across biomes; no chunk spike > 20 ms |
| 3. Physics | No step/render jitter; main-thread physics ≈ 0 |
| 4. VFX | 100K particles at 60 FPS; no effect > 2 ms |
| 5. Atmosphere | No single effect > 1 ms; mobile disables clouds |
| 6. Hardening | 60 FPS desktop, 30 FPS mobile, cold start < 15 s |

Current status against these: [METRICS.md](METRICS.md).

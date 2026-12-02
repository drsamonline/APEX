# Decisions

Where the Blueprint left a choice open, or where following it literally would have produced a worse result, this file records what was chosen and why.

## D1 — The TypeScript core is not a toy

**Context.** The Blueprint mandates Rust → WASM for the simulation core. A browser build machine may not have Rust, and a contributor cloning the repo should not need a 400 MB toolchain to see the game run.

**Decision.** `crates/apex-core` is the production core. `src/sim/ts-core.ts` mirrors it operation for operation, and `src/sim/parity.ts` replays one input tape through both and compares checksums. The page loads WASM when it is present and falls back silently when it is not, reporting which core is live in the HUD.

**Consequence.** Two implementations to keep in sync. The parity check is the guard, and it runs on every deploy.

## D2 — WebGL2 fallback uses the node renderer, not WebGLRenderer

**Context.** The Blueprint says "if WebGPU is unavailable, fall back to `WebGLRenderer`" while also requiring every shader to be authored in TSL. Those two requirements conflict: `WebGLRenderer` cannot consume TSL node materials.

**Decision.** Three rungs: WebGPU node renderer → the same node renderer with `forceWebGL: true` (TSL → GLSL) → classic `WebGLRenderer` with non-node materials as a last resort.

**Consequence.** The TSL requirement survives on every machine that can run WebGL2 at all. The classic path exists only so the page never fails to boot.

## D3 — The WebGPU adapter is probed before a renderer touches the canvas

**Context.** A renderer that fails to initialise can leave the canvas with a claimed context, poisoning every fallback after it.

**Decision.** `probeWebGPU()` requests an adapter and a device, destroys the device, and only then constructs a renderer.

**Consequence.** One extra device request at boot (~ms) in exchange for a fallback path that actually works.

## D4 — Physics split: the sim owns intent, the worker owns resolution

**Context.** The Blueprint puts Rapier in a worker and keeps a collider-only world on the main thread. It does not say who owns the player's position.

**Decision.** The sim core integrates a *predicted* position from velocity; the worker resolves collisions and its position is authoritative, adopted by the sim each frame via `setPosition`. The main-thread `QueryWorld` holds static geometry only, for synchronous raycasts (camera pull-in today, power targeting in Batch 4).

**Consequence.** One frame of latency between intent and resolution, invisible at 60 Hz and removed entirely by interpolation when needed.

## D5 — Downward velocity is suppressed while grounded

**Context.** With gravity applied every step, the character controller translates the capsule down by the full desired amount each tick, producing a slow sink of roughly 5 cm per second into the floor.

**Decision.** The worker zeroes the vertical component when the previous step reported ground contact. Snap-to-ground already handles walking downhill, so nothing is lost.

**Consequence.** The capsule rests at y = 1.015–1.019 (half-height 1.0 plus the 0.02 controller offset) and stays there.

## D6 — `@interverse/three-particles` was rejected

**Context.** The Blueprint names it as the VFX backbone. The repository exists but ships **no licence file** and has five stars.

**Decision.** Not adopted. Batch 4 will use a TSL-authored GPU particle emitter in this repo. The ability schema in `src/vfx/abilities.ts` is written now so the emitter has a contract to satisfy.

**Consequence.** More work in Batch 4, and a dependency whose terms are actually known.

## D7 — Draw calls are read from `info.render.drawCalls`

**Context.** On the WebGPU node renderer `info.render.calls` counts every call since page load; it never resets. A HUD reading it reports a number that climbs forever.

**Decision.** `readRenderInfo()` prefers `drawCalls`, falls back to `calls` for the classic renderer.

**Consequence.** The draw-call number is honest on both backends. This was caught by the smoke test, not by reading the docs.

## D8 — Shadows are off in Batch 1

**Context.** A directional shadow map is the cheapest way to ground a character visually and one of the easiest ways to blow a mobile budget.

**Decision.** No shadow map. A canvas radial-gradient contact shadow follows the capsule at zero GPU cost.

**Consequence.** Revisit in Batch 5 with cascaded shadow maps behind the quality preset, once there is something worth casting shadows.

## D9 — A streamed heightfield quadtree, not a cube-sphere planet

**Context.** The Blueprint specifies cube-sphere quadtree terrain from `AskAlice/threejs-worldgen`, so the world can be seen from orbit and wraps without seams.

**Decision.** Batch 2 delivers a streamed heightfield quadtree with a floating-origin rebase: the same streaming, LOD and precision machinery, without planet topology. World extent is effectively unbounded, because the origin rebases at 4 km and chunks are generated on demand from a seed.

**Why.** A cube-sphere is only worth its cost when the world has to wrap or be viewed from orbit. Neither is on the critical path to a playable sandbox, and the cube-sphere version cannot be validated in this environment. The streamer is written behind a `TerrainStreamer` interface precisely so it can be replaced.

**Trigger to revisit.** A requirement to see the world from orbit, or a world that must wrap. At that point `world/terrain.ts` is refactored onto cube-sphere faces and nothing else changes.

## D10 — Scatter waits for assets

**Context.** Batch 2 also specifies `InstancedMesh2` scatter with per-instance culling and LOD.

**Decision.** Not delivered yet. Scattering boxes on a hillside proves nothing about the pipeline; the value arrives with real vegetation models in Batch 7.

**Consequence.** Draw calls stay at 16–24 instead of dropping to ~10. Recorded as open, not as done.

## D11 — Terrain normals are computed, not accumulated

**Context.** `computeVertexNormals()` averages only the faces a vertex owns. At a chunk border that is half a neighbourhood, so the normal leans towards the missing side and every chunk edge renders as a dark crease — a grid of lines across the world.

**Decision.** Central differences over a padded height sample: one extra generator call per chunk, exact, seamless, and cheaper than the accumulate-and-normalise pass.

**Consequence.** Chunk borders are invisible. The same padded sample feeds the apron's normals, which is what stops the LOD skirt rendering as a black band.

## D12 — Rapier heightfields are indexed `[xIndex * (n + 1) + zIndex]`

**Context.** Rapier's heightfield row/column order is not documented in a way that survives contact with the API. The first implementation was transposed, which mirrors the collision surface across the diagonal: the player fell through hills that were visibly solid, and stood on ground that was not there.

**Decision.** Measured it — a 4×4 heightfield with `height = i*10 + j`, then raycast at known points to see which axis each index followed. The answer is recorded here and in both call sites.

**Consequence.** Terrain and physics now agree to 0.03–0.34 m, the latter being the character controller's offset.

## D13 — InstancedMesh2 is incompatible with the node renderer

**Context.** Batch 2 called for `@three.ez/instanced-mesh` so vegetation would get per-instance frustum culling, LOD and BVH raycasting — features stock `InstancedMesh` lacks. The package was installed and wired.

**What happened.** Every instance threw `Cannot read properties of undefined (reading 'get')` inside the library's `patchMaterial`, called from `onBeforeRender`. The library patches WebGL materials by rewriting their shader source. This project renders through the WebGPU node renderer (forced onto WebGL2), where materials are node graphs with no shader source to patch. The throw took the whole frame with it — draw calls collapsed from 17 to 4 and the scene vanished.

**Decision.** Plain `THREE.InstancedMesh`, two draw calls for 630 props. The dependency was removed.

**What is lost.** Per-instance culling. 1 300 instances are submitted whether or not they are on screen. At 40 triangles a tree that is 28 000 triangles — affordable on a GPU, and measurable in the HUD.

**Trigger to revisit.** If the node renderer gains an equivalent, or if the project ever runs on the classic `WebGLRenderer`, `InstancedMesh2` is a two-line swap back.

## D14 — The FFT stays on the CPU

**Context.** The Blueprint's ocean is a GPU transform: a compute shader inverting the spectrum, so the cost is the GPU's and the main thread is untouched.

**What blocks it.** This build environment has no WebGPU adapter — every run reports `No available adapters` and the renderer falls back to the node pipeline on WebGL2. A compute path written here would never execute, never be profiled, and never be compared against the CPU result. It would be shipped on faith.

**Decision.** Keep the CPU transform, and make it adapt: the update rate halves when an inversion overruns 3 ms and recovers when there is headroom. The spectrum size follows the quality preset.

**Why this is the safer trade.** A broken compute path breaks the sea on exactly the machines that have WebGPU — the ones with the best hardware and the highest expectations. A slower CPU path is slow everywhere, visibly, and measurable. Between an unverified optimisation and a verified compromise, the compromise ships.

**Trigger to revisit.** A machine with WebGPU, where the compute path can be written, executed, and compared against the CPU result before it becomes the default.

## D15 — The figure faces -Z, and the lean is negative

**Context.** Play testing reported four things at once: the character stared at the camera, movement felt reversed, flight did not work, and the flight pose looked wrong.

**What was actually wrong.** Three separate sign errors, all downstream of one convention:

- the visor was built at `z = +0.155`, so the face pointed at the camera, which sits at +Z behind the player. Every "reversed movement" report was this: the figure slid away from the camera while looking into it.
- `inner.rotation.x = lean` was positive. A positive rotation about X tips the top of a body towards +Z — backwards, for a figure facing -Z. The run and flight lean both pitched the wrong way.
- the flight arm pose used `+0.85`, which swings a hanging arm towards -Z — the facing direction. The arms reached forward instead of sweeping back.

**Decision.** One convention, written down: **the figure faces -Z; the camera sits at +Z; a positive rotation about X swings a hanging limb forward.** The visor is at -Z, the lean is applied negative, and the flight arms are negative.

**Also fixed.** Flight was a key you had to hold. It is a toggle now, which is what a player expects from a mode.

**Consequence.** Three sign errors is a convention that was never written down. It is written down now.

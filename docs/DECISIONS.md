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

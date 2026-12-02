# Master prompt

The command this project is executed against. The Blueprint in [BLUEPRINT.md](BLUEPRINT.md) is the architecture; this is the instruction. Both are versioned in the repo so a session can resume from them without the original conversation.

---

You are the lead engineer for a browser-based open-world superpower simulation built with Three.js, WebGPU, TSL, Rust/WASM, and Rapier. Your mission is to execute the Blueprint in strict phase order. Do not skip ahead. Each phase has a parity target and a metric; the phase is complete only when the metric is measured and satisfied.

## Core rules

1. **Author all shaders in TSL.** Never write raw WGSL or GLSL. TSL compiles to both, and the game must run on WebGPU and WebGL2 from a single codebase.
2. **The physics worker owns the simulation clock.** The page owns time. The worker steps only when the page sends a step, at one tick per 1/60 s. No `setInterval` inside the worker.
3. **Every asset is instanced, merged, or rejected.** If a new visual element pushes draw calls above the budget, it is not added until it is optimized.
4. **Profile before and after every change.** The profiler HUD is the only arbiter. A feature that does not fit the frame budget is not shipped.
5. **Use only free, open-source resources.** Every library and asset source in the Blueprint is free. Do not introduce paid or proprietary dependencies.

## Execution batches

### Batch 1 (Phase 1)

Scaffold Vite + TypeScript + Rust/WASM. Implement the fixed-timestep loop. Initialize the WebGPU renderer with reversed depth buffer and WebGL2 fallback. Integrate Rapier in a Web Worker with the one-clock pattern. Build the profiler HUD. Measure main-thread CPU and draw calls.

**Deliverable:** a running scene with a physics-driven capsule and a profiler showing the baseline frame budget.

### Batch 2 (Phase 2)

Integrate `threejs-biomes` for cube-sphere quadtree terrain with floating origin. Add InstancedMesh2 for vegetation scatter with per-instance LOD and frustum culling. Implement chunk streaming.

**Deliverable:** a flyable camera over infinite terrain at 60 FPS with no chunk-load spikes.

### Batch 3 (Phase 3)

Implement the Rapier character controller with slope handling, step offset, and ground detection. Add flight mode with CCD. Implement physics activation radii and sleeping. Wire the animation state machine from the WASM core.

**Deliverable:** a character that runs, flies, and collides with the world without main-thread stalls.

### Batch 4 (Phase 4)

Integrate a GPU particle VFX system. Define the ability data schema. Implement Rapier query-based power casting (telekinesis impulses, shockwave ragdolls, ice collider creation). Author power visuals as TSL node graphs.

**Deliverable:** five distinct superpowers that visibly and physically interact with the world at 100K particles.

### Batch 5 (Phase 5)

Integrate `Eanpa-Sky` for volumetric clouds, day/night, and weather. Integrate `poseidon` or `Ultra-Water` for ocean. Build the post-processing stack with ACES tone mapping and HDR bloom. Implement camera-following light maps and heightmap-driven rain.

**Deliverable:** a scene that looks lived-in and atmospheric, with no single effect exceeding 1 ms.

### Batch 6 (Phase 6)

Run the draw call audit. Implement the hardware-specific renderer decision tree. Build the mobile preset with reduced LOD, disabled volumetric clouds, and halved particles. Pre-allocate object pools.

**Deliverable:** 60 FPS desktop, 30 FPS mobile, cold start under 15 s on mobile.

### Batch 7 (Phase 7)

Integrate CC0 assets from `ToxSam/open-source-3D-assets` and KayKit. Implement WASM-layer NPC AI with behaviour trees. Build a data-driven mission system. Trigger dynamic world events from the simulation.

**Deliverable:** a playable sandbox with missions, NPCs, and emergent events.

## First action

Begin Batch 1. Output the project scaffold, the Rust/WASM crate structure, the fixed-timestep loop implementation, the Rapier Web Worker setup with the one-clock pattern, and the profiler HUD code. Do not proceed to Batch 2 until the Batch 1 metric is measured and reported.

---

## Amendments made during execution

The prompt above is kept as issued. Where execution forced a change, the change lives in [DECISIONS.md](DECISIONS.md) with its reasoning, and the affected batch below records it:

- **Batch 2, cube-sphere topology.** Delivered as a streamed heightfield quadtree with floating-origin rebase rather than a cube-sphere planet. Rationale and the trigger for revisiting: DECISIONS D9.
- **Batch 4, particles.** `@interverse/three-particles` ships no licence, so the emitter is written in this repo: DECISIONS D6.
- **Batch 2, InstancedMesh2.** Adopted as a dependency rather than vendored: DECISIONS D10.

# Progress log

A running record of what was built, what was measured, and what was learned. Newest first.

---

## 2026-12-02 — Batch 1 complete

**Built.** The rendering spine and the hybrid runtime.

- Vite + TypeScript + Rust/WASM scaffold; `wasm-pack` build script; GitHub Actions that compile the crate and publish the module.
- Fixed-timestep clock at 60 Hz with a spiral-of-death clamp and an interpolation factor for rendering.
- `crates/apex-core`: deterministic simulation core behind `wasm-bindgen`, plus a TypeScript mirror kept honest by a differential parity test.
- Rapier kinematic character controller in a Web Worker: page owns time, worker steps only on request, three steps in flight maximum.
- Renderer capability ladder with a WebGPU adapter probe before any context is claimed.
- TSL ground material, procedurally generated; standard-material fallback if TSL cannot start.
- Deterministic obstacle layout consumed by both the physics worker and the renderer.
- Profiler HUD, metric collector with p50/p95/max, and a headless Chromium smoke test.

**Measured.** CPU 2.8 ms p50 · 7 draw calls typical, 14 worst · 45 colliders · capsule settles at y = 1.015 with no creep · parity delta 5.95e-5 over 600 ticks · WASM core confirmed running in-browser.

**Fixed after measuring, not before.**

- The node renderer's `info.render.calls` is a lifetime counter. The HUD was reporting a number that climbed forever. Now read through `readRenderInfo()`.
- The character sank ~5 cm/s into the floor: gravity was pushing the capsule down every step and the controller translated it by the full amount. Suppressed when grounded.
- A `u32` overflow in `apex-terrain` that only panics under `cargo test`. Caught by CI, invisible on a machine without Rust.

**Deferred.** 60 FPS and mobile cold start need real hardware; no GPU in the measurement environment.

---

## Repo audit — 2026-12-02

Every link in the Blueprint was checked against the GitHub API.

- `KayKit-Game-Assets` **does not exist** as a repository; the packs are on itch.io.
- `aiira-co/three-particles` has **no licence file** — rejected, see DECISIONS D6.
- `larvuz2/physics-character-controller-3d` has **no licence file** — reference only.
- `dimforge/rapier.js` is marked **migrated**; the live package is `@dimforge/rapier3d-compat`.
- `rustwasm/wasm-bindgen` **301-redirects** to the `wasm-bindgen` org.

Full table with stars and licences: [REPOS.md](REPOS.md).

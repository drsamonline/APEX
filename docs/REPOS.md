# Repositories: what is used, what is not, and why

Every link in the Blueprint was checked against the GitHub API on 2026-12-02. Star counts and licence fields are as returned that day. A blueprint claim that did not survive contact with the API is recorded as such.

## Adopted now (Batch 1, in the build)

| Repo | Licence | Stars | Role |
| :--- | :--- | ---: | :--- |
| [`mrdoob/three.js`](https://github.com/mrdoob/three.js) | MIT | 120 029 | Renderer, scene graph, TSL, node materials. `three@0.187.0` |
| [`dimforge/rapier.js`](https://github.com/dimforge/rapier.js) | Apache-2.0 | 700 | Physics. The repo is marked **migrated**; the live package is `@dimforge/rapier3d-compat@0.21.0` |
| [`rustwasm/wasm-bindgen`](https://github.com/rustwasm/wasm-bindgen) | MIT/Apache-2.0 | — | Rust → WASM boundary. The URL now **301-redirects** to the `wasm-bindgen` org |
| [`vitejs/vite`](https://github.com/vitejs/vite) | MIT | — | Build and dev server (`vite@8.4.1`) |

## Adopted in a later batch

| Repo | Licence | Stars | Batch | Role |
| :--- | :--- | ---: | :--- | :--- |
| [`agargaro/instanced-mesh`](https://github.com/agargaro/instanced-mesh) | MIT | 489 | 2 | **Rejected in practice** — installed, wired, and it throws under the node renderer. See DECISIONS D13 |
| [`AskAlice/threejs-worldgen`](https://github.com/AskAlice/threejs-worldgen) | Apache-2.0 | 5 | 2 | Seeded climate, blended biomes, quadtree streaming, floating origin |
| [`CK42BB/procedural-landscapes-threejs`](https://github.com/CK42BB/procedural-landscapes-threejs) | MIT | 14 | 2 | WebGPU compute terrain with a WebGL2 fallback path |
| [`SkyeShark/SeedThree`](https://github.com/SkyeShark/SeedThree) | MIT | 122 | 2 | Infinite tree and plant species generation |
| [`dgreenheck/ez-tree`](https://github.com/dgreenheck/ez-tree) | MIT | 1 805 | 2 | Alternative procedural tree generator, far more mature than the above |
| [`SkyeShark/Eanpa-Sky`](https://github.com/SkyeShark/Eanpa-Sky) | MIT | 59 | 5 | Volumetric clouds, weather fronts, lightning, day/night |
| [`owenyuwono/poseidon`](https://github.com/owenyuwono/poseidon) | MIT | 326 | 5 | FFT ocean, WebGPU/TSL |
| [`Spiri0/Threejs-WebGPU-IFFT-Ocean`](https://github.com/Spiri0/Threejs-WebGPU-IFFT-Ocean) | MIT | 143 | 5 | Alternative WebGPU FFT ocean |
| [`Humpalumps/Ultra-Water`](https://github.com/Humpalumps/Ultra-Water) | MIT | 696 | 5 | WebGL2 FFT ocean: shore breakers, foam, caustics, buoyancy |
| [`pmndrs/postprocessing`](https://github.com/pmndrs/postprocessing) | Zlib | 3 014 | 5 | Bloom and grade — used only if the node pipeline is not enough |
| [`ToxSam/open-source-3D-assets`](https://github.com/ToxSam/open-source-3D-assets) | see note | 180 | 7 | 991+ GLB models, JSON registry |
| [`majidmanzarpour/vibe-coding-starter-pack-3d-multiplayer`](https://github.com/majidmanzarpour/vibe-coding-starter-pack-3d-multiplayer) | MIT | 326 | 8 | Rust/WASM + Three.js + Vite multiplayer reference |

## Rejected or corrected

| Blueprint claim | Reality | Decision |
| :--- | :--- | :--- |
| `aiira-co/three-particles` is the VFX backbone | Repo exists, **5 stars, no licence file** | Rejected. Batch 4 uses a TSL emitter written here. See DECISIONS D6 |
| `KayKit-Game-Assets` is a GitHub repo | **404** — there is no such repository | KayKit's CC0 packs are distributed on itch.io (`kaylousberg.itch.io`), not GitHub |
| `ToxSam/open-source-3D-assets` is CC0 | GitHub reports `NOASSERTION`, not CC0 | Treat as per-asset: check each model's own licence before shipping it |
| `larvuz2/physics-character-controller-3d` is a usable controller | Exists, **1 star, no licence file** | Reference for reading only. Not vendored — no licence means no rights |
| `preetanshmgohil-sketch/open-world-3d` is a GTA-style reference | Exists, **2 stars, `NOASSERTION`** | Reference for structure only, not vendored |
| `dimforge/rapier.js` is the package to install | Repo marked **MIGRATED** | Install `@dimforge/rapier3d-compat`, not the repo name |
| `rustwasm/wasm-bindgen` | **301** redirect | Same project, new org. The `crates.io` package name is unchanged |

## Your own repositories, reviewed

The Blueprint asked for "our repos" as well. These were checked by metadata and file layout; none is vendored yet, because none is licensed for it and none is a drop-in component. They are logged as references for the batches where they apply.

| Repo | Language | Why it is relevant | Batch |
| :--- | :--- | :--- | :--- |
| `INDIA` | JS | 24 monuments built as procedural three.js geometry with no downloaded meshes — the same "generate, never download" discipline this project uses | 2, 7 |
| `Hellgate` | JS | Doom-style arena FPS in three.js; movement, weapon and sector-map patterns | 3 |
| `neon-games` | CSS/JS | Two open-world browser games on a shared engine; packaging and Pages deployment patterns | 7 |
| `raylib-starter` | C | Fixed timestep, scenes, CRC-checked save, ECS — the C expression of the same loop this repo runs | 1 (pattern only) |
| `aethelgard-rpg-engine` | JS | Dependency-free engine architecture; useful contrast for the WASM boundary | 7 |
| `retro-strike` | HTML | Custom software 3D renderer — a useful reference for what the frame budget actually buys | — |

### Mined for code

Each was cloned and read, not just listed. Only one piece survived the bar — does it solve a problem APEX actually has, in a way that is better than writing it fresh?

| Repo | Read | Taken |
| :--- | :--- | :--- |
| `Hellgate` | `play/src/audio.js` (482 lines), `textures.js`, `hud.js` | **Adopted.** The WebAudio synthesiser became `src/audio/sfx.ts`. It solves a real problem — APEX had no audio and no asset budget — and the architecture (master limiter, occlusion path, beds, tension) is better than a from-scratch attempt would have been. |
| `INDIA` | `assets/js/monument-engine.js` (1 930 lines) and the per-monument builders | **Not yet.** Excellent procedural geometry — arches, domes, jali screens — but it is Batch 7 material: there is nothing to build a city out of until there are missions to put in it. |
| `neon-games` | `docs/index.html`, support block, UPI QR pattern | **Pattern adopted.** The landing page's support section follows the same shape: portrait-free, three handles, UPI id copyable on click. |
| `aethelgard-rpg-engine` | `docs/`, badge SVGs, `SAVE-FORMAT.md` | **Badge pattern adopted** for the README and docs index. Save format is a Batch 8 concern. |
| `retro-strike` | file layout, `assets/screenshots` | **No.** A custom software renderer is the opposite of what a WebGPU project needs. |
| `dance-fight` | `docs/play/` single-file packaging | **No.** Nothing here that Vite does not already do better. |

Nothing was copied without its licence permitting it: `Hellgate` and `INDIA` are MIT, and the port is recorded in [CREDITS.md](../CREDITS.md).

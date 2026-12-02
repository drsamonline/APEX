# Mining the author's repositories

APEX does not reinvent what already exists in the same account. This file records what was read, what was taken, and what is queued — with the depth of the read stated, because "reviewed" means nothing without it.

**Scope:** 204 repositories scanned. 16 cloned and read line by line. 24 more listed and queued with a target batch.

---

## Adopted — code is in this repository

| Repo | Read | Taken | Lands in |
| :--- | :--- | :--- | :--- |
| [`Hellgate`](https://github.com/drsamonline/Hellgate) | `play/src/audio.js` 482 lines, `textures.js`, `hud.js` | WebAudio synthesiser: master limiter, positional panning with occlusion, breathing drone, ambient beds, tension. Rewritten in TypeScript with footsteps and flight instead of gunfire | `src/audio/sfx.ts` |
| [`eldervale`](https://github.com/drsamonline/eldervale) | `core/SaveSystem.ts` 200+ lines | Versioned, self-healing localStorage persistence: every field coerced with a fallback, unreadable blob returns null, foreign seed keeps settings but drops position | `src/core/save.ts` |
| [`neon-games`](https://github.com/drsamonline/neon-games) | `docs/index.html`, support block | Landing-page support section: three handles, copyable UPI id, no portrait dependency | `index.html` |
| [`aethelgard-rpg-engine`](https://github.com/drsamonline/aethelgard-rpg-engine) | `docs/assets/badge-*.svg`, docs index | Badge and document-index pattern | `README.md`, `docs/README.md` |

## Queued — read, mapped, not yet ported

| Repo | What is in it | Target |
| :--- | :--- | :--- |
| [`neon-engine`](https://github.com/drsamonline/neon-engine) | `ai.js` **Director** (spawn pacing, hordes, noise investigation), `biomes.js` (blended biome install), `campaign.js` (missions with phases and metrics), `loot.js`, `leveling.js`, `Traffic`, `Puddles`, `Skyline`, `SnowCover`, `hud.js`, `menus.js` | 4, 5, 7 |
| [`eldervale`](https://github.com/drsamonline/eldervale) | `core/Engine.ts` (post stack, quality tiers), `entities/Player.ts`, `world/Terrain.ts`, `WorldBuilder.ts`, `DayNight.ts`, `systems/QuestSystem.ts`, `InventorySystem.ts`, `CombatSystem.ts`, `ui/Dialogue.ts`, `HUD.ts`, `QuestLog.ts` | 3, 5, 7 |
| [`game-kit`](https://github.com/drsamonline/game-kit) | Fixed-timestep loop, input, scene stack, save/load, maths — 2 734 lines, the direct comparison for `src/core/clock.ts` | 3 |
| [`art-kit`](https://github.com/drsamonline/art-kit) | Indexed palette, pixel canvas, draw ops — the procedural texture layer APEX has no answer for yet | 5 |
| [`audio-kit`](https://github.com/drsamonline/audio-kit) | ADSR envelopes, oscillator voices, music theory — the layer above `sfx.ts` | 5 |
| [`neonboom`](https://github.com/drsamonline/neonboom) | 27 procedurally synthesised loops and a hardware-style sequencer | 5 |
| [`ambient-sound-studio`](https://github.com/drsamonline/ambient-sound-studio) | 25 synthesised ambient layers | 5 |
| [`motion-kit`](https://github.com/drsamonline/motion-kit) | Springs and easings — camera damping is currently hand-rolled | 3 |
| [`ml-kit`](https://github.com/drsamonline/ml-kit) | tf-idf, k-NN, k-means — the clustering the world director needs to read player behaviour | 7 |
| [`frame-kit`](https://github.com/drsamonline/frame-kit) | Self-describing frame format with checksum | 8 |
| [`export-kit`](https://github.com/drsamonline/export-kit) | Save to device, ZIP packaging | 6 |
| [`ui-kit`](https://github.com/drsamonline/ui-kit) | Reactive UI layer for the HUD and menus | 7 |
| [`INDIA`](https://github.com/drsamonline/INDIA) | `monument-engine.js` 1 930 lines plus per-monument builders: arches, domes, jali screens, all procedural | 7 |
| [`neon-velocity`](https://github.com/drsamonline/neon-velocity) | Procedural sprite generation, zero binary assets | 7 |
| [`saga-vn-engine`](https://github.com/drsamonline/saga-vn-engine) | Dialogue and branching narrative | 7 |
| [`weft8-kit`](https://github.com/drsamonline/weft8-kit) | Auditable, step-limited rule engine | 7 |
| [`NIDHI`](https://github.com/drsamonline/NIDHI) | Records, tags, `[[links]]` — the shape a lore codex needs | 7 |
| [`raylib-starter`](https://github.com/drsamonline/raylib-starter) | Fixed timestep, scenes, CRC-checked save, ECS in one C file — the C statement of the same loop | reference |
| [`a2z`](https://github.com/drsamonline/a2z), [`smlz`](https://github.com/drsamonline/smlz) | Compression and archive handling in the browser | 6 |
| [`savehorse`](https://github.com/drsamonline/savehorse) | A 13-module Rust workspace — the crate layout `crates/` is modelled on | reference |
| [`kinemotif`](https://github.com/drsamonline/kinemotif), [`kinemorph`](https://github.com/drsamonline/kinemorph) | Animation authoring | 3 |
| [`Scrap-and-Gun`](https://github.com/drsamonline/Scrap-and-Gun), [`eon-commando`](https://github.com/drsamonline/eon-commando), [`neon-runner`](https://github.com/drsamonline/neon-runner) | Complete browser game loops and single-file packaging | reference |

## Rejected — with the reason

| Repo | Why not |
| :--- | :--- |
| [`retro-strike`](https://github.com/drsamonline/retro-strike) | A custom software renderer; the opposite of what a WebGPU project needs |
| [`dance-fight`](https://github.com/drsamonline/dance-fight) | Rhythm-game timing and single-file packaging that Vite already does better |
| [`The_Browser`](https://github.com/drsamonline/The_Browser) | A C++ browser engine; not a component, a different program |
| `app-*` (44 repos) | Offline single-file utilities with no game systems |
| `pico`, `Sorta`, `TaskMeet`, `abhilekh` | Document and automation tooling; nothing a simulation needs |

---

## What this changes about the plan

| Finding | Consequence |
| :--- | :--- |
| `neon-engine` already has a Director, biome installer and mission campaign | Batch 7 is a porting job, not a design job — its scope estimate drops |
| `eldervale` is a working third-person action RPG in TypeScript with three.js | Batch 3's controller, camera and animation work has a reference implementation in the same account, same stack |
| `art-kit` exists | Terrain detail textures (a visible weakness now) have an in-house answer; no need to invent one |
| `game-kit` predates `src/core/clock.ts` | Batch 3 should diff the two rather than assume the newer one is better |

## The rule this file enforces

A repository is only marked **Adopted** when its code is in this tree and its licence permits it. Everything else is queued, and a queue entry without a target batch is not a queue entry.

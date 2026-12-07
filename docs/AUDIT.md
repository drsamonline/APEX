# Audit — 2026-12-02

A full pass over the repository after all eight batches: code, documents, links and numbers. What was checked, what was found, what was fixed.

## Method

| Check | How |
| :--- | :--- |
| Types | `tsc --noEmit` across 50 modules |
| Build | `vite build`, both entry points, bundle sizes |
| Dead code | every module checked for an importer |
| Stubs | every `STUB` marker checked against what replaced it |
| Links | every relative path in `README.md` and `index.html` resolved on disk |
| Numbers | every figure in the docs traced to a measurement in `METRICS.md` |
| Rust | 23 tests via CI; warnings read from the build log |
| Secrets | no keys, tokens or credentials in the tree |

## Found and fixed

| Finding | Severity | Action |
| :--- | :--- | :--- |
| `src/atmosphere/sky.ts` — a Batch 5 stub superseded by `daynight.ts` and `weather.ts`, still in the tree | dead code | removed |
| `src/ai/npc.ts` — a Batch 7 stub superseded by `brain.ts` and `npcs.ts` | dead code | removed |
| `src/world/scatter.ts` — was a stub, silently indistinguishable from live code | misleading | **since implemented**; 630 props in 2 draw calls |
| Draw-call figures differed across README and METRICS (7, 10–24, 16–24, 25–29) because each was true at a different batch | documentation | unified to the current measured range, per-batch figures stay in METRICS |
| Missions used absolute world coordinates, but the spawn is chosen by a terrain search — `first-contact` pointed 432 m away and could never complete | gameplay bug | trigger coordinates are now offsets from the spawn |

## Checked and clean

| Check | Result |
| :--- | :--- |
| `tsc --noEmit` | clean |
| `vite build` | clean, both entry points |
| `TODO` / `FIXME` / `HACK` | none |
| `any` in `src` | none outside the two deliberate module-shim casts |
| Stray `console.log` | one, in the `?bench` path, intentional |
| Broken relative links | none |
| Secrets in the tree | none |
| Rust warnings | none in the last CI build |

## Known and accepted

| Item | Why it is accepted |
| :--- | :--- |
| `window.__APEX` is a global debug surface | it is the metric harness; documented in the README |
| 818 KB play bundle (216 KB gzip) | three plus the game. Rapier is 4.1 MB of inline WASM and lives in its own chunk, loaded only by the worker and by the query world after first paint |
| Scatter has no per-instance culling | `InstancedMesh2` is incompatible with the node renderer — DECISIONS D13 |
| Frame-rate gates unverified | no GPU in this environment |

## Second pass — 2026-12-03

A read-through after the game grew: every number in the README against the build, every link against the tree, every control against the code.

| Finding | Severity | Action |
| :--- | :--- | :--- |
| `docs/PROGRESS.md` contained the entire log **twice** — 44 sections for 22 entries | documentation | second copy cut |
| README status table showed batches 4–7 as **next**; all four were done | documentation | corrected |
| README badge read `rust tests 17 passing`; the build has 23 | documentation | corrected |
| README controls line predated dodge, ability select, quality, weather, zoom and restart | documentation | rewritten against `play.html` |
| `src/vfx/abilities.ts` header still said `STUB` | misleading | rewritten |
| `Backspace` cleared the save and reset physics but not missions or powers — a second, inconsistent reset path | gameplay | removed; `R` does the whole job |
| Draw-call and triangle figures in README, METRICS and DECISIONS were from before shadows and the sea | documentation | updated, with the old value kept where it is historical |
| `DECISIONS D13` claimed 1 300 scatter instances; the scatter is 630 | documentation | corrected |

**Re-measured after the pass:** boot 1.7 s · draws 32–34 · triangles 59.5 K · 11 chunks resident · 405 trees + 225 rocks · jitter 0.0 mm · 8 NPCs · 48 bodies active · sky 0.15 ms · weather 0.06 ms · water 5.28 ms per update · AI 1.26 ms · particles 0.01 ms · powers 0.05 ms.

Two of those were over the 1 ms per-effect gate on this machine — water and AI. Water has since been benchmarked in isolation (`scripts/bench-ocean.sh`) at **0.28 ms**; the 5.3 ms was contention. AI now has one (`scripts/bench-ai.sh`): **0.076 ms per frame** for eight NPCs, 0.261 ms for thirty-two. Both effects pass their gate once measured properly.

## Found by looking from altitude

| Item | Detail |
| :--- | :--- |
| The fog did not match the sky's horizon | Day grading set fog to the tint alone; the dome shows tint x its baked horizon colour, up to 78 % brighter. A hard curved band across the sky. |
| 30 m chunk skirts were visible as walls | Enough to cover any LOD gap and 25 m more than needed; at a shallow angle they read as z-fighting. Now 6 m. |
| The sky dome did not follow the camera | A 900 m sphere at the origin, outrun by flying up or walking far. |

## Found by loading the shader-programming skill

| Item | Detail |
| :--- | :--- |
| Two reversed `smoothstep` edges | `materials.ts` used `smoothstep(0.78, 0.5, ny)` and `water.ts` used `smoothstep(0.92, 0.75, ny)`. GLSL leaves that undefined when `e0 >= e1`. SwiftShader here implements it permissively; a real driver need not, which makes this the most likely difference between the build environment and the machine reporting problems. Both rewritten as `1 - smoothstep(lo, hi, x)`. |

## Found by loading the input-systems skill

| Item | Detail |
| :--- | :--- |
| The dodge was held, not edge | Holding `X` re-dodged every 0.9 s cooldown, forever. Now reads `input.pressed()`, which is true on the press frame only. |
| Touch stick used a per-axis deadzone | Diagonals below 0.35 on each axis produced no movement at all, and everything snapped to eight directions. Now radial at 0.22 with the direction from the angle. |

## Found by loading the game-ui-ux skill

| Item | Detail |
| :--- | :--- |
| Hint line overflowed the viewport | 1601 px wide at 1280, clipped on both sides. Now wraps and caps at 94 vw. |
| Ability description overlapped the bar | Measured at every viewport, then moved above the bar's own top. |
| No safe-area insets | A notched phone put the health strip under the cutout. `env(safe-area-inset-*)` on every fixed element. |
| HUD wrote to the DOM every frame | Twenty fields, twice each, sixty times a second, mostly unchanged. Now dirty-checked: 53 % skipped even here. |
| Colour-only health warning | Low health adds a `!` marker, not just red. |

## Found by loading the camera-systems skill

| Item | Detail |
| :--- | :--- |
| Pitch clamp was symmetric at ±87° | An orbit should allow −80° down and only +45° up, or it tips over the player's head. Now asymmetric. |
| No slingshot reset | Teleporting or respawning dragged the smoothed camera across the level. The rig now cuts on any target jump over 12 m — which covers teleports, respawns and origin rebases alike. |
| No look-ahead | The camera framed where the player was, not where they were going. Added, eased, capped at 2.6 m. |

## Found by loading the game-feel skill

| Item | Detail |
| :--- | :--- |
| Camera shake was dead code | `CameraRig.shake()` set a field nothing read. The apply block had been lost in an edit; no test asserted on the camera, so nothing noticed. Rebuilt as trauma² with summed sines, real-time decay, tiers, and a reduce-motion switch. |
| Hit-stop did not exist | Added at 0.05–0.07 s, timed in real time so it cannot fail to end, with the newest call owning the restore. |
| `PCFSoftShadowMap` warning on every boot | It has been an alias for `PCFShadowMap` since r182; the renderer now asks for what it actually gets. |

## Found by looking, not by testing

| Item | Detail |
| :--- | :--- |
| The objective beam was a solid column | The fade shader assumed a 0..1 local Y; a THREE cylinder runs −H/2..+H/2, so the gradient never reached zero. Present, visible, tested for, and wrong. |

## Known drift this audit cannot fix

| Item | Detail |
| :--- | :--- |
| `assets/readme/card.svg` claims **"Batch 1 of 7 is playable"** | All eight batches are done. The card is regenerated by a tool outside this repository, which re-inserts the same sentence on every push: a correction was committed at `fd683fe` and reverted 12 minutes later at `a801ef3`. Fixing the output is pointless; the source text of the generator is where the change belongs. |

Everything else in the repository is corrected in place when it drifts. This one is left as the generator writes it, and recorded here so the contradiction is not mistaken for an oversight.

## Open items this audit did not close

| Item | Batch | Note |
| :--- | :--- | :--- |
| InstancedMesh2 scatter | 2 | needs assets |
| FFT ocean | 5 | flat animated surface today |
| Hosted shard, delta sync | 8 | loopback harness only |
| "World feels authored" | 7 | playtest judgement |

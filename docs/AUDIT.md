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

## Open items this audit did not close

| Item | Batch | Note |
| :--- | :--- | :--- |
| InstancedMesh2 scatter | 2 | needs assets |
| FFT ocean | 5 | flat animated surface today |
| Hosted shard, delta sync | 8 | loopback harness only |
| "World feels authored" | 7 | playtest judgement |

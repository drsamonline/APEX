# The simulation ABI

Two implementations, one contract. Anything that changes here changes in three places: `src/sim/types.ts`, `crates/apex-core/src/lib.rs`, and whichever side consumes it.

## State block

`read(out)` writes ten `f32` values. Same order in both cores.

| Index | Field | Units |
| ---: | :--- | :--- |
| 0 | `x` | metres |
| 1 | `y` | metres |
| 2 | `z` | metres |
| 3 | `vx` | m/s |
| 4 | `vy` | m/s |
| 5 | `vz` | m/s |
| 6 | `yaw` | radians |
| 7 | `pitch` | radians |
| 8 | `stateBits` | bitmask |
| 9 | `frame` | ticks since reset |

## Input bits

| Bit | Name | Key |
| ---: | :--- | :--- |
| 0 | `FORWARD` | W / ↑ |
| 1 | `BACK` | S / ↓ |
| 2 | `LEFT` | A / ← |
| 3 | `RIGHT` | D / → |
| 4 | `JUMP` | Space |
| 5 | `SPRINT` | Shift |
| 6 | `FLY` | F |
| 7 | `DESCEND` | C / Ctrl |

## State bits

| Bit | Name | Meaning |
| ---: | :--- | :--- |
| 0 | `GROUNDED` | physics worker reports ground contact |
| 1 | `FLYING` | flight mode active this tick |
| 2 | `SPRINTING` | sprint held |
| 3 | `JUMPED` | jump fired this tick |

## Methods

```
tick(input: u32, yaw: f32, dt: f32)   // exactly one fixed step
set_grounded(grounded: bool)
set_position(x: f32, y: f32, z: f32)  // adopt the worker's authoritative result
state() -> f32[10]
reset()
checksum() -> f64                     // determinism probe
```

## Worker protocol

Page → worker:

```ts
{ type: 'init', seed: number, gravity: number, spawn: {x,y,z} }
{ type: 'step', seq: number, dt: number, dx: number, dy: number, dz: number }
{ type: 'reset', seq: number }
```

Worker → page:

```ts
{ type: 'ready', buildMs: number, colliderCount: number }
{ type: 'state', seq: number, x, y, z, grounded: boolean, stepMs: number }
{ type: 'error', message: string }
```

`dx/dy/dz` are a **translation for this step**, not a velocity — the page multiplies before sending. At most three steps are in flight; a fourth is dropped and counted. A dropped step at 60 Hz is invisible; a growing queue is a permanently sluggish player.

## Determinism

`checksum()` is a weighted sum of position, velocity and frame count. Replaying one 600-tick input tape must produce the same checksum on every platform and in both cores.

```js
await window.__APEX.parity()
// { ok: true, ticks: 600, tsChecksum: 12345.67, wasmChecksum: 12345.67, delta: 0 }
```

Returns `ok: false` with `reason: 'WASM core not built'` when only the TypeScript mirror is present.

### On the tolerance

The check passes at `delta < 1e-3`. A real 600-tick replay currently lands at `5.95e-5`: the WASM core integrates in `f32` and the TypeScript mirror in `f64`, so the checksums differ in the sixth decimal. That is rounding, not behaviour. A behavioural divergence moves the number by orders of magnitude, which is why the threshold sits where it does rather than at machine epsilon.

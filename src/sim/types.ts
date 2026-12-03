/**
 * The simulation ABI.
 *
 * Two implementations satisfy `SimCore`: the Rust crate in `crates/apex-core`
 * (compiled to WASM by CI) and the TypeScript mirror in `ts-core.ts`. They must
 * produce identical numbers for identical tick sequences — `npm run test:parity`
 * replays a fixed input tape through both and compares checksums.
 */

/** Input bitmask. Mirrors `IN_*` in `crates/apex-core/src/lib.rs`. */
export const INPUT = {
  FORWARD: 1 << 0,
  BACK: 1 << 1,
  LEFT: 1 << 2,
  RIGHT: 1 << 3,
  JUMP: 1 << 4,
  SPRINT: 1 << 5,
  FLY: 1 << 6,
  DESCEND: 1 << 7,
  /** Dodge / dash. Edge-triggered by the input layer. */
  DODGE: 1 << 8
} as const

/** State bitmask. Mirrors `ST_*` in `crates/apex-core/src/lib.rs`. */
export const STATE = {
  GROUNDED: 1 << 0,
  FLYING: 1 << 1,
  SPRINTING: 1 << 2,
  JUMPED: 1 << 3
} as const

/** Layout of the state block: pos(3) vel(3) yaw pitch stateBits frame. */
export const STATE_LEN = 10
export const SX = 0
export const SY = 1
export const SZ = 2
export const SVX = 3
export const SVY = 4
export const SVZ = 5
export const SYAW = 6
export const SPITCH = 7
export const SBITS = 8
export const SFRAME = 9

export const FIXED_DT = 1 / 60

export type CoreBackend = 'wasm' | 'ts'

export interface SimCore {
  readonly backend: CoreBackend
  /** Advance exactly one fixed step. */
  tick(input: number, yaw: number, dt: number): void
  /** Physics worker reports ground contact. */
  setGrounded(grounded: boolean): void
  /** Adopt the authoritative position resolved by the physics worker. */
  setPosition(x: number, y: number, z: number): void
  /** Restore a full state from an authoritative snapshot (netcode). */
  setState(x: number, y: number, z: number, vx: number, vy: number, vz: number): void
  /** Add to velocity — a shove from outside the simulation, e.g. a hit or a dash. */
  push(vx: number, vy: number, vz: number): void
  /** Write the state block into `out` (length >= STATE_LEN) and return it. */
  read(out: Float32Array): Float32Array
  reset(): void
  /** Determinism probe — a fixed input tape must always yield this value. */
  checksum(): number
}

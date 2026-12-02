/** xorshift32 — mirrors `Rng` in `crates/apex-ai`. Deterministic across JS and Rust. */
export class Rng {
  private state: number

  constructor(seed: number) {
    this.state = seed === 0 ? 0x9e3779b9 : seed >>> 0
  }

  nextU32(): number {
    let x = this.state
    x ^= x << 13
    x >>>= 0
    x ^= x >>> 17
    x ^= x << 5
    x >>>= 0
    this.state = x
    return x
  }

  /** Uniform in [0,1). */
  next(): number {
    return this.nextU32() / 4294967296
  }

  /** Uniform in [min,max). */
  range(min: number, max: number): number {
    return min + this.next() * (max - min)
  }

  /** Uniform integer in [min,max]. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1))
  }
}

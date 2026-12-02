/**
 * Per-effect cost.
 *
 * Batch 5's gate is "no single effect above 1 ms", which is unanswerable from a
 * single frame total. This wraps each subsystem's update in a stopwatch and
 * keeps an exponential average, so the HUD can name the thing that is expensive
 * instead of implying the frame is uniformly slow.
 */

export class EffectTimings {
  private values = new Map<string, number>()

  /** Time `fn`, record under `name`, and return whatever it returned. */
  measure<T>(name: string, fn: () => T): T {
    const t0 = performance.now()
    const result = fn()
    const dt = performance.now() - t0
    const previous = this.values.get(name) ?? dt
    this.values.set(name, previous + (dt - previous) * 0.1)
    return result
  }

  get(name: string): number {
    return this.values.get(name) ?? 0
  }

  /** The most expensive effect right now. */
  get worst(): { name: string; ms: number } {
    let name = '—'
    let ms = 0
    for (const [key, value] of this.values) {
      if (value > ms) {
        ms = value
        ms = value
        name = key
      }
    }
    return { name, ms }
  }

  get total(): number {
    let sum = 0
    for (const value of this.values.values()) sum += value
    return sum
  }
}

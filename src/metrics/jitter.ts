/**
 * Step-versus-render jitter.
 *
 * The Batch 3 gate is "no jitter between physics step and render". The honest
 * way to measure that is not to look at it: it is to compare how far the
 * rendered position moved this frame against how far the simulation says it
 * moved, and average the disagreement. A smooth interpolation sits in the
 * millimetres; a stuttering one is visibly larger and the number says so.
 */

export class JitterMeter {
  private samples = new Float32Array(120)
  private cursor = 0
  private count = 0
  private lastRenderX = Number.NaN
  private lastRenderZ = Number.NaN
  private lastSimX = Number.NaN
  private lastSimZ = Number.NaN
  /** Worst single-frame disagreement since reset, metres. */
  peak = 0

  push(renderX: number, renderZ: number, simX: number, simZ: number): void {
    if (Number.isNaN(this.lastRenderX)) {
      this.lastRenderX = renderX
      this.lastRenderZ = renderZ
      this.lastSimX = simX
      this.lastSimZ = simZ
      return
    }
    const renderDelta = Math.hypot(renderX - this.lastRenderX, renderZ - this.lastRenderZ)
    const simDelta = Math.hypot(simX - this.lastSimX, simZ - this.lastSimZ)
    const disagreement = Math.abs(renderDelta - simDelta)

    // A teleport or a floating-origin rebase moves both positions by metres in
    // one frame. That is not jitter and must not be averaged into it — reset the
    // baseline and skip the sample.
    if (renderDelta > 2 || simDelta > 2) {
      this.lastRenderX = renderX
      this.lastRenderZ = renderZ
      this.lastSimX = simX
      this.lastSimZ = simZ
      return
    }

    this.samples[this.cursor] = disagreement
    this.cursor = (this.cursor + 1) % this.samples.length
    if (this.count < this.samples.length) this.count++
    if (disagreement > this.peak) this.peak = disagreement

    this.lastRenderX = renderX
    this.lastRenderZ = renderZ
    this.lastSimX = simX
    this.lastSimZ = simZ
  }

  /** Mean disagreement in metres. */
  get mean(): number {
    if (this.count === 0) return 0
    let sum = 0
    for (let i = 0; i < this.count; i++) sum += this.samples[i]
    return sum / this.count
  }

  reset(): void {
    this.cursor = 0
    this.count = 0
    this.peak = 0
    this.lastRenderX = Number.NaN
  }
}

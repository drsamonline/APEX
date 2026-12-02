/**
 * Fixed-timestep clock.
 *
 * The page owns wall-clock time; the simulation is advanced in exact 1/60 s
 * steps. Rendering happens at display rate and interpolates between the last
 * two simulation states using `alpha`. This is the pattern the Blueprint calls
 * the one-clock rule: nothing inside the worker or the sim core ever reads a
 * timer of its own.
 */
export class FixedStepClock {
  readonly step: number
  readonly maxStepsPerFrame: number
  /** Interpolation factor in [0,1) between the previous and current sim state. */
  alpha = 0
  /** Steps run in the most recent `advance()` call. */
  lastSteps = 0

  private accumulator = 0
  private last = 0
  private primed = false
  private dropped = 0

  constructor(hz = 60, maxStepsPerFrame = 5) {
    this.step = 1 / hz
    this.maxStepsPerFrame = maxStepsPerFrame
  }

  /** Number of steps the caller must run this frame. */
  advance(nowMs: number): number {
    if (!this.primed) {
      this.last = nowMs
      this.primed = true
      this.lastSteps = 0
      return 0
    }

    // Clamp after a tab switch or a long stall so we never spiral.
    let dt = (nowMs - this.last) / 1000
    this.last = nowMs
    if (dt > 0.25) dt = 0.25
    if (dt < 0) dt = 0

    this.accumulator += dt

    let steps = 0
    while (this.accumulator >= this.step && steps < this.maxStepsPerFrame) {
      this.accumulator -= this.step
      steps++
    }
    if (this.accumulator >= this.step) {
      // Still behind after the cap: drop the backlog rather than freeze.
      this.dropped += this.accumulator
      this.accumulator = 0
    }

    this.alpha = this.accumulator / this.step
    this.lastSteps = steps
    return steps
  }

  /** Seconds of simulation time thrown away to protect the frame budget. */
  get droppedSeconds(): number {
    return this.dropped
  }

  reset(): void {
    this.accumulator = 0
    this.primed = false
    this.alpha = 0
    this.lastSteps = 0
  }
}

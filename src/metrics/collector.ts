/**
 * Metric collector — turns frames into the numbers the Blueprint gates on.
 *
 * Batch 1 gates: main-thread CPU < 8 ms, draw calls < 100 on desktop.
 * Everything here is a ring buffer of numbers; nothing allocates per frame
 * beyond two array writes.
 */

export interface FrameRecord {
  frameMs: number
  cpuMs: number
  drawCalls: number
  triangles: number
  steps: number
}

export interface MetricSummary {
  samples: number
  fps: number
  frameMs: { p50: number; p95: number; max: number }
  cpuMs: { p50: number; p95: number; max: number }
  drawCalls: { p50: number; max: number }
  trianglesMax: number
  stepsPerFrame: { p50: number; max: number }
  framesOverBudget: number
  budgetMs: number
}

const CAPACITY = 900

export class Metrics {
  private frameMs = new Float32Array(CAPACITY)
  private cpuMs = new Float32Array(CAPACITY)
  private draws = new Uint16Array(CAPACITY)
  private tris = new Float32Array(CAPACITY)
  private steps = new Uint8Array(CAPACITY)
  private head = 0
  private count = 0
  readonly budgetMs: number

  constructor(budgetMs = 16.67) {
    this.budgetMs = budgetMs
  }

  record(r: FrameRecord): void {
    const i = this.head
    this.frameMs[i] = r.frameMs
    this.cpuMs[i] = r.cpuMs
    this.draws[i] = Math.min(r.drawCalls, 65535)
    this.tris[i] = r.triangles
    this.steps[i] = Math.min(r.steps, 255)
    this.head = (i + 1) % CAPACITY
    if (this.count < CAPACITY) this.count++
  }

  reset(): void {
    this.head = 0
    this.count = 0
  }

  summary(): MetricSummary {
    const n = this.count
    if (n === 0) {
      const zero = { p50: 0, p95: 0, max: 0 }
      return {
        samples: 0,
        fps: 0,
        frameMs: zero,
        cpuMs: zero,
        drawCalls: { p50: 0, max: 0 },
        trianglesMax: 0,
        stepsPerFrame: { p50: 0, max: 0 },
        framesOverBudget: 0,
        budgetMs: this.budgetMs
      }
    }

    const frame = percentile(this.frameMs, n, [0.5, 0.95])
    const cpu = percentile(this.cpuMs, n, [0.5, 0.95])
    const draw = percentile(this.draws, n, [0.5, 0.95])
    const step = percentile(this.steps, n, [0.5, 0.95])

    let trisMax = 0
    let over = 0
    for (let i = 0; i < n; i++) {
      if (this.tris[i] > trisMax) trisMax = this.tris[i]
      if (this.frameMs[i] > this.budgetMs) over++
    }

    const meanFrame = mean(this.frameMs, n)
    return {
      samples: n,
      fps: meanFrame > 0 ? 1000 / meanFrame : 0,
      frameMs: { p50: frame[0], p95: frame[1], max: maxOf(this.frameMs, n) },
      cpuMs: { p50: cpu[0], p95: cpu[1], max: maxOf(this.cpuMs, n) },
      drawCalls: { p50: draw[0], max: maxOf(this.draws, n) },
      trianglesMax: trisMax,
      stepsPerFrame: { p50: step[0], max: maxOf(this.steps, n) },
      framesOverBudget: over,
      budgetMs: this.budgetMs
    }
  }
}

function percentile(buf: Float32Array | Uint16Array | Uint8Array, n: number, qs: number[]): number[] {
  const copy = Array.from(buf.subarray(0, n)).sort((a, b) => a - b)
  return qs.map((q) => copy[Math.min(n - 1, Math.floor(q * n))])
}

function maxOf(buf: Float32Array | Uint16Array | Uint8Array, n: number): number {
  let m = 0
  for (let i = 0; i < n; i++) if (buf[i] > m) m = buf[i]
  return m
}

function mean(buf: Float32Array, n: number): number {
  let s = 0
  for (let i = 0; i < n; i++) s += buf[i]
  return s / n
}

import * as THREE from 'three'
import { FixedStepClock } from './core/clock'
import { InputState } from './core/input'
import { createRenderer, readRenderInfo, QUALITY } from './render/renderer'
import { buildScene } from './render/scene'
import { CameraRig } from './render/camera'
import { Profiler } from './render/profiler'
import { PhysicsClient } from './physics/client'
import type { QueryWorld } from './physics/query-world'
import { TsCore } from './sim/ts-core'
import { loadWasmCore } from './sim/wasm-core'
import { runParityCheck } from './sim/parity'
import { FIXED_DT, SX, SY, SZ, SVX, SVY, SVZ, STATE_LEN, type SimCore } from './sim/types'
import { Metrics } from './metrics/collector'

/**
 * APEX — Batch 1 wiring.
 *
 * Order matters: renderer (capability ladder) → scene → sim core (WASM or TS
 * mirror) → physics worker → loop. Every number on the HUD is measured, not
 * assumed.
 */

const canvas = document.getElementById('viewport') as HTMLCanvasElement
const bootEl = document.getElementById('boot') as HTMLElement
const bootMsg = document.getElementById('boot-msg') as HTMLElement
const bootBar = document.getElementById('boot-bar') as HTMLElement

function progress(fraction: number, message: string): void {
  bootBar.style.width = `${Math.round(fraction * 100)}%`
  bootMsg.textContent = message
}

function fail(message: string): void {
  bootMsg.textContent = message
  bootMsg.style.color = '#ff6b6b'
}

const params = new URLSearchParams(location.search)
const benchMode = params.has('bench')
const benchDuration = Number(params.get('benchMs') ?? 12000)

async function main(): Promise<void> {
  progress(0.08, 'probing renderer…')
  const bundle = await createRenderer(canvas)
  const budget = QUALITY[bundle.backend].maxDrawCalls

  progress(0.32, `${bundle.backend} — building scene`)
  const sceneBundle = await buildScene(bundle.nodeBased, budget)

  progress(0.58, 'loading simulation core')
  const wasm = await loadWasmCore()
  const sim: SimCore = wasm ?? new TsCore()

  progress(0.72, 'starting physics worker')
  const physics = new PhysicsClient()
  let physicsError: string | null = null
  physics.setErrorHandler((message) => {
    physicsError = message
    console.error('[apex] physics:', message)
  })
  await Promise.race([physics.whenReady(), delay(10000)])

  // The query world drags Rapier into the page. Load it *after* first paint so
  // it never sits on the boot path or in the main chunk.
  let query: QueryWorld | undefined
  void import('./physics/query-world')
    .then(({ QueryWorld: QW }) => {
      query = new QW()
      return query.init()
    })
    .catch((err: unknown) => console.warn('[apex] query world unavailable', err))

  progress(0.9, 'warming up')
  const rig = new CameraRig(canvas.clientWidth / Math.max(1, canvas.clientHeight))
  const profiler = new Profiler(document.getElementById('hud') as HTMLElement)
  const input = new InputState(canvas)
  const metrics = new Metrics(16.67)
  const clock = new FixedStepClock(60)

  const stateBuf = new Float32Array(STATE_LEN)
  const targetPos = new THREE.Vector3()
  let firstSync = true
  // FPS from the median of the last 30 frame deltas. An exponential average
  // lags badly on a slow machine and would report a comfortable 60 while the
  // page crawls — the HUD must not flatter us.
  const frameDeltas = new Float32Array(30)
  let frameDeltaCursor = 0
  let frameDeltaCount = 0
  let fps = 60
  let simMs = 0
  let lastFrameAt = performance.now()

  const resize = (): void => {
    const w = canvas.clientWidth || window.innerWidth
    const h = canvas.clientHeight || window.innerHeight
    bundle.renderer.setSize(w, h, false)
    rig.resize(w / Math.max(1, h))
  }
  window.addEventListener('resize', resize)
  resize()

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyP') profiler.toggle()
    if (e.code === 'KeyR') {
      sim.reset()
      physics.reset()
      metrics.reset()
      firstSync = true
    }
  })

  let raf = 0
  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame)
    const cpuStart = performance.now()
    const frameDelta = Math.max(0, now - lastFrameAt)
    lastFrameAt = now
    const dt = Math.min(0.1, frameDelta / 1000)

    // --- fixed-step simulation ---
    const steps = clock.advance(now)
    const bits = input.sample()
    for (let i = 0; i < steps; i++) {
      const t0 = performance.now()
      sim.tick(bits, input.yaw, FIXED_DT)
      simMs += performance.now() - t0
      sim.read(stateBuf)
      physics.step(FIXED_DT, stateBuf[SVX], stateBuf[SVY], stateBuf[SVZ])
      input.consumeEdges()
    }

    // --- authoritative transform from the physics worker ---
    if (physics.ready) {
      const s = physics.state
      sim.setPosition(s.x, s.y, s.z)
      sim.setGrounded(s.grounded)
      targetPos.set(s.x, s.y, s.z)
      if (firstSync) {
        sceneBundle.player.position.copy(targetPos)
        firstSync = false
      } else {
        sceneBundle.player.position.lerp(targetPos, 1 - Math.exp(-32 * dt))
      }
    } else {
      sim.read(stateBuf)
      sceneBundle.player.position.set(stateBuf[SX], stateBuf[SY], stateBuf[SZ])
    }

    sceneBundle.player.rotation.y = input.yaw

    rig.update(
      sceneBundle.player.position.x,
      sceneBundle.player.position.y,
      sceneBundle.player.position.z,
      input.yaw,
      input.pitch,
      dt,
      query
    )

    bundle.renderer.render(sceneBundle.scene, rig.camera)

    const cpuMs = performance.now() - cpuStart
    const info = readRenderInfo(bundle.renderer)
    metrics.record({
      frameMs: frameDelta,
      cpuMs,
      drawCalls: info.calls,
      triangles: info.triangles,
      steps
    })

    frameDeltas[frameDeltaCursor] = Math.max(0.5, frameDelta)
    frameDeltaCursor = (frameDeltaCursor + 1) % frameDeltas.length
    if (frameDeltaCount < frameDeltas.length) frameDeltaCount++
    const sortedDeltas = Array.from(frameDeltas.subarray(0, frameDeltaCount)).sort((a, b) => a - b)
    fps = 1000 / sortedDeltas[Math.floor(sortedDeltas.length / 2)]
    profiler.update(
      {
        backend: bundle.backend,
        core: sim.backend,
        fps,
        frameMs: frameDelta,
        cpuMs,
        simMs: steps > 0 ? simMs / steps : 0,
        workerRttMs: physics.medianRtt,
        drawCalls: info.calls,
        triangles: info.triangles,
        steps,
        drawCallBudget: budget
      },
      now
    )
    simMs = 0
  }

  progress(1, 'ready')
  bootEl.classList.add('is-out')
  window.setTimeout(() => {
    bootEl.hidden = true
  }, 460)

  requestAnimationFrame((t) => {
    lastFrameAt = t
    frame(t)
  })

  if (physicsError) console.warn('[apex] physics reported an error during boot')

  // --- public surface for the metric harness and for debugging ---
  window.__APEX = {
    backend: bundle.backend,
    core: sim.backend,
    adapter: bundle.adapterInfo,
    groundMaterial: sceneBundle.groundMaterialIsNode ? 'tsl' : 'standard',
    groundMaterialError: sceneBundle.groundMaterialError ?? null,
    rendererInitMs: bundle.initMs,
    physicsBuildMs: physics.buildMs,
    colliders: physics.colliderCount,
    report: () => metrics.summary(),
    state: () => {
      sim.read(stateBuf)
      return Array.from(stateBuf)
    },
    physics: () => ({ ...physics.state }),
    reset: () => {
      sim.reset()
      physics.reset()
      metrics.reset()
      firstSync = true
    },
    stop: () => cancelAnimationFrame(raf),
    parity: () => runParityCheck(),
    debug: { scene: sceneBundle.scene, renderer: bundle.renderer, physics, sim }
  }

  if (benchMode) {
    window.setTimeout(() => {
      const report = metrics.summary()
      console.log('[apex][bench]', JSON.stringify(report))
      document.title = `APEX bench — ${report.fps.toFixed(1)} fps, ${report.cpuMs.p50.toFixed(2)} ms cpu`
    }, benchDuration)
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

main().catch((err: unknown) => {
  console.error(err)
  fail(`boot failed: ${err instanceof Error ? err.message : String(err)}`)
})

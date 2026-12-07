import * as THREE from 'three'
import { FixedStepClock } from './core/clock'
import { InputState } from './core/input'
import { createTouchControls, prefersTouch } from './core/touch'
import { createRenderer, readRenderInfo, type Backend } from './render/renderer'
import { buildHumanoid } from './render/humanoid'
import { buildScene } from './render/scene'
import { createTerrainMaterial, setUnlitTerrain } from './render/materials'
import { CameraRig } from './render/camera'
import { Profiler } from './render/profiler'
import { PhysicsClient } from './physics/client'
import type { QueryWorld } from './physics/query-world'
import { TsCore } from './sim/ts-core'
import { loadWasmCore } from './sim/wasm-core'
import { runParityCheck } from './sim/parity'
import { FIXED_DT, INPUT, SX, SY, SZ, SVX, SVY, SVZ, SBITS, STATE, STATE_LEN, type SimCore } from './sim/types'
import { Metrics } from './metrics/collector'
import { JitterMeter } from './metrics/jitter'
import { EffectTimings } from './metrics/effects'
import { resolveQuality, writeQualityOverride, PROFILES, type Quality } from './core/quality'
import { TerrainStreamer } from './world/terrain'
import { loadTerrainSource } from './world/terrain-source'
import { findSpawn } from './world/spawn'
import { Scatter } from './world/scatter'
import { SaveSystem, emptySave } from './core/save'
import { Sfx } from './audio/sfx'
import { AudioDirector } from './audio/director'
import { ParticleSystem, primeParticleModules } from './vfx/particles'
import { DayNight } from './atmosphere/daynight'
import { Weather, type WeatherKind } from './atmosphere/weather'
import { createWater } from './render/water'
import { createPost } from './render/post'
import { createMarker } from './render/marker'
import { PowerRuntime } from './vfx/powers'
import { NpcManager } from './ai/npcs'
import { Director } from './ai/brain'
import { MissionRuntime } from './content/missions'
import { createNetHarness } from './net/loopback'
import { setWasmBase } from './sim/wasm-module'

/**
 * APEX — boot and frame loop.
 *
 * Order matters: renderer (capability ladder) → terrain generator → scene →
 * sim core (WASM or TS mirror) → physics worker → loop. Every number on the HUD
 * is measured, not assumed.
 */

const SEED = 0xa9e7
/** Rebase the world origin once the player is this far from it, in metres. */
const REBASE_DISTANCE = 4096

const canvas = document.getElementById('viewport') as HTMLCanvasElement
const bootEl = document.getElementById('boot') as HTMLElement
const bootMsg = document.getElementById('boot-msg') as HTMLElement
const bootBar = document.getElementById('boot-bar') as HTMLElement

function progress(fraction: number, message: string): void {
  bootBar.style.width = `${Math.round(fraction * 100)}%`
  bootMsg.textContent = message
}

let toastTimer = 0
function toast(message: string): void {
  const el = document.getElementById('toast')
  if (!el) return
  el.textContent = message
  el.hidden = false
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    el.hidden = true
  }, 2200)
}

/**
 * Show a failure a player can act on.
 *
 * A red line of text on a spinner is not a diagnosis. Every failure gets the
 * message, the build's own state, and a button that reloads on the known-good
 * backend — because the most likely cause of a stuck boot is the GPU path, and
 * the player should not have to know that.
 */
function fail(message: string, detail?: string): void {
  bootMsg.textContent = message
  bootMsg.style.color = '#ff6b6b'
  bootBar.style.background = '#ff6b6b'

  // The raw error, in small grey text. A friendly sentence is for the player;
  // the actual message is for whoever has to fix it, and hiding it turns every
  // bug report into a guessing game.
  if (detail && !document.getElementById('boot-detail')) {
    const line = document.createElement('p')
    line.id = 'boot-detail'
    line.textContent = detail
    line.style.cssText =
      'margin:10px 0 0;max-width:640px;color:#8a93a3;font:400 11px/1.5 ui-monospace,monospace;' +
      'word-break:break-word;user-select:text'
    bootMsg.after(line)
  }

  const boot = document.getElementById('boot')
  if (!boot || document.getElementById('boot-retry')) return

  const actions = document.createElement('div')
  actions.id = 'boot-actions'
  actions.style.cssText = 'margin-top:18px;display:flex;gap:10px;flex-wrap:wrap;justify-content:center'

  const retry = document.createElement('button')
  retry.id = 'boot-retry'
  retry.type = 'button'
  retry.textContent = 'Reload without the GPU path'
  retry.style.cssText =
    'padding:9px 16px;border:1px solid #57e0c8;border-radius:6px;background:rgba(87,224,200,0.12);' +
    'color:#57e0c8;font:500 12px/1 ui-monospace,monospace;cursor:pointer'
  retry.onclick = () => {
    const url = new URL(location.href)
    url.searchParams.set('backend', 'webgl2')
    location.href = url.toString()
  }

  const reload = document.createElement('button')
  reload.type = 'button'
  reload.textContent = 'Reload'
  reload.style.cssText =
    'padding:9px 16px;border:1px solid rgba(120,160,180,0.3);border-radius:6px;background:none;' +
    'color:#7d95a5;font:500 12px/1 ui-monospace,monospace;cursor:pointer'
  reload.onclick = () => location.reload()

  actions.append(retry, reload)
  boot.querySelector('div')?.append(actions)
}

/**
 * Run an optional subsystem, and carry on without it if it throws.
 *
 * The sea, the particles and bloom are all TSL. A driver that rejects one node
 * should cost the player that effect, not the whole game — and the failure
 * should be visible in the console rather than swallowed.
 */
const degraded: string[] = []

async function optional<T>(label: string, make: () => Promise<T> | T): Promise<T | null> {
  try {
    return await make()
  } catch (err) {
    console.warn(`[apex] ${label} unavailable, continuing without it.`, err)
    degraded.push(`${label}: ${err instanceof Error ? err.message : String(err)}`)
    return null
  }
}

/**
 * Fall back to WebGL2, once per session.
 *
 * If the GPU path throws — at boot or on the first frame — the honest move is
 * not to describe the error at the player, it is to reload on the backend that
 * works. Guarded by sessionStorage so a machine where *both* paths fail does
 * not reload forever.
 */
const FALLBACK_KEY = 'apex.fell-back'
function fallBackToWebGL2(reason: unknown): boolean {
  const message = reason instanceof Error ? reason.message : String(reason)
  try {
    if (sessionStorage.getItem(FALLBACK_KEY) === '1') return false
    sessionStorage.setItem(FALLBACK_KEY, '1')
  } catch {
    // Storage blocked: a reload loop is worse than a red screen, so do not try.
    return false
  }
  console.warn('[apex] GPU path failed, reloading on WebGL2:', message)
  const url = new URL(location.href)
  url.searchParams.set('backend', 'webgl2')
  location.replace(url.toString())
  return true
}

/**
 * Hit-stop: freeze the simulation for a few dozen milliseconds on an impact.
 *
 * Timed in real time, not simulated time, or the freeze never ends. Only the
 * newest call restores, so two hits 30 ms apart do not let the first timer end
 * the second freeze. Disabled by the reduce-motion setting.
 */
let hitStopUntil = 0
function hitStop(seconds: number): void {
  if (!motionAllowed) return
  hitStopUntil = Math.max(hitStopUntil, performance.now() + seconds * 1000)
}

/**
 * Reduce-motion. The feel skill is explicit that shake strength and camera
 * motion are accessibility settings, not a later pass.
 */
let motionAllowed = true

const BOOT_START = performance.now()
let BOOT_DONE = 0
const params = new URLSearchParams(location.search)
const benchMode = params.has('bench')
const benchDuration = Number(params.get('benchMs') ?? 12000)

async function main(): Promise<void> {
  setWasmBase(document.baseURI)
  setUnlitTerrain(params.has('unlit'))
  const { quality, profile, source: qualitySource } = resolveQuality()
  // A boot that never finishes is the worst failure there is: the page is
  // alive, the loader spins, and nothing says why. This watchdog turns a hang
  // into a sentence, and names the escape hatch.
  const bootWatchdog = window.setTimeout(() => {
    if (BOOT_DONE) return
    fail(
      `Boot is taking longer than expected. Last step: “${bootMsg.textContent ?? 'starting'}”. ` +
        `Try ${location.pathname}?backend=webgl2 — if that loads, the GPU path is the problem.`
    )
  }, 25000)

  progress(0.08, `probing renderer (${quality})…`)
  // `?backend=webgl2` forces the known-good path; `?backend=webgpu` forces the
  // new one. Both exist so a misbehaving GPU path is diagnosable from a URL.
  const forcedBackend = (() => {
    const value = params.get('backend')
    if (value === 'webgl2' || value === 'webgl2-tsl' || value === 'webgpu') return value as Backend
    return undefined
  })()

  const bundle = await createRenderer(canvas, {
    forceBackend: forcedBackend,
    antialias: profile.antialias,
    pixelRatioCap: profile.pixelRatioCap,
    shadowMapSize: profile.shadowMapSize
  })
  const budget = profile.drawCallBudget

  progress(0.24, 'loading terrain generator')
  const terrainSource = await loadTerrainSource()
  const terrainMaterial = await createTerrainMaterial(bundle.nodeBased)
  const streamer = new TerrainStreamer(terrainSource, terrainMaterial.material, {
    // Reserve ~18 draw calls for everything that is not terrain: props, NPCs,
    // the player, the sea, the marker, the sky and the shadow pass.
    maxChunks: Math.max(12, profile.drawCallBudget - 18),
    seed: SEED,
    viewDistance: profile.terrainViewDistance,
    chunkRes: profile.terrainChunkRes,
    buildBudgetMs: profile.terrainBuildBudgetMs
  })

  progress(0.4, `${bundle.backend} — building scene`)
  const groundY = (x: number, z: number): number => terrainSource.height(SEED, x, z)
  // One spawn decision, made once: the scene, the props and the physics worker
  // all take their positions from it.
  const spawn = findSpawn(terrainSource, SEED)
  const sceneBundle = await buildScene(bundle.nodeBased, budget, groundY, spawn, profile.shadowRadius)
  sceneBundle.scene.add(streamer.group)

  // --- atmosphere ---------------------------------------------------------
  const sun = sceneBundle.scene.children.find(
    (o): o is THREE.DirectionalLight => o instanceof THREE.DirectionalLight
  )
  const hemi = sceneBundle.scene.children.find(
    (o): o is THREE.HemisphereLight => o instanceof THREE.HemisphereLight
  )
  const sky = sceneBundle.scene.getObjectByName('sky') as THREE.Mesh | undefined
  const dayNight = sun && hemi && sky
    ? (await optional('day/night grade', () => new DayNight({ sun, hemi, scene: sceneBundle.scene, sky, renderer: bundle.renderer })))
    : null

  // Enough quads that a 50 m swell is resolved even on the low preset.
  // Spectrum size, not tessellation: the plane gets one quad per spectrum cell.
  const marker = await optional('objective marker', () => createMarker(bundle.nodeBased))
  if (marker) sceneBundle.scene.add(marker.group)

  const water = await optional('ocean', () =>
    createWater(bundle.nodeBased, {
      size: quality === 'high' ? 128 : quality === 'medium' ? 64 : 32,
      amplitude: quality === 'low' ? 0.7 : 1,
      updateHz: quality === 'low' ? 15 : 20
    })
  )
  if (water) sceneBundle.scene.add(water.mesh)

  // Vegetation and rock scatter. InstancedMesh2 gives per-instance culling, so
  // the cost is the visible subset rather than the whole ring.
  const scatterCount = profile.drawCallBudget >= 80 ? 1 : 0.45
  const scatter = await optional('scatter', () => {
    const s = new Scatter(terrainSource, {
      seed: SEED,
      trees: Math.round(900 * scatterCount),
      rocks: Math.round(500 * scatterCount),
      // Inside the first ring of chunks: scatter beyond the streamed terrain
      // floats in the air until the chunks arrive.
      radius: Math.min(170, profile.terrainViewDistance * 0.28)
    })
    sceneBundle.scene.add(s.group)
    return s
  })

  const npcCount = profile.drawCallBudget >= 80 ? 16 : 8
  const npcs = new NpcManager(npcCount, groundY, spawn)
  sceneBundle.scene.add(npcs.mesh)

  // --- player health -------------------------------------------------------
  let playerHp = 100
  let sinceDamage = 0
  let knockedOut = false
  let dodgeCooldown = 0
  let dodges = 0
  let lastBits = 0
  /** Seconds of invulnerability left. A dodge is a commitment, not a shield. */
  let invulnerable = 0

  const vignette = document.getElementById('vignette')
  const flashDamage = (): void => {
    if (!vignette) return
    vignette.style.opacity = '1'
    window.setTimeout(() => {
      if (vignette) vignette.style.opacity = '0'
    }, 120)
  }

  npcs.onAttack = (damage: number) => {
    if (knockedOut || invulnerable > 0) return
    playerHp = Math.max(0, playerHp - damage)
    // medium tier: 0.30-0.50 trauma, 0.04-0.06 s stop
    rig.shake(0.42)
    hitStop(0.05)
    flashDamage()
    // Shoved away from whatever hit you, not towards it.
    const away = Math.atan2(sceneBundle.player.position.x - 0, sceneBundle.player.position.z - 0)
    sim.push(Math.sin(away) * 4, 1.6, Math.cos(away) * 4)
    sinceDamage = 0
    sfx.play('hurt')
    if (playerHp <= 0) {
      knockedOut = true
      sfx.play('down')
      toast('you went down — respawning')
      window.setTimeout(() => {
        physics.teleport(spawn.x, spawn.z)
        // Without the snap the smoothed camera flies the length of the map
        // back to the spawn point instead of arriving there.
        rig.snap()
        playerHp = 100
        knockedOut = false
        firstSync = true
      }, 1400)
    }
  }
  npcs.onDown = (count: number) => {
    toast(`one down — ${count} on the ground`)
  }

  const director = new Director()
  const missions = new MissionRuntime({ x: spawn.x, z: spawn.z })

  progress(0.58, 'loading simulation core')
  const wasm = await loadWasmCore()
  const sim: SimCore = wasm ?? new TsCore()

  progress(0.7, 'starting physics worker')
  const physics = new PhysicsClient(SEED, -24, { x: spawn.x, z: spawn.z })
  let physicsError: string | null = null
  physics.setErrorHandler((message) => {
    physicsError = message
    console.error('[apex] physics:', message)
  })
  await Promise.race([physics.whenReady(), delay(12000)])

  let query: QueryWorld | undefined
  void import('./physics/query-world')
    .then(({ QueryWorld: QW }) => {
      query = new QW()
      return query.init(SEED)
    })
    .catch((err: unknown) => console.warn('[apex] query world unavailable', err))

  // Particles need the node modules primed before the pool is built. On the
  // classic WebGL path there is no TSL, so the pool is skipped rather than
  // silently drawing nothing.
  let particles: ParticleSystem | null = null
  if (bundle.nodeBased) {
    particles = await optional('particle pool', async () => {
      const [webgpu, tsl] = await Promise.all([import('three/webgpu'), import('three/tsl')])
      primeParticleModules(webgpu as unknown as Record<string, any>, tsl as unknown as Record<string, any>)
      const pool = new ParticleSystem(profile.particles)
      sceneBundle.scene.add(pool.points)
      return pool
    })
  }

  const weather = (await optional('weather', () => new Weather(sceneBundle.scene, particles, groundY, {
    sun: sceneBundle.sun,
    hemi: sceneBundle.scene.children.find(
      (o): o is THREE.HemisphereLight => o instanceof THREE.HemisphereLight
    ) ?? new THREE.HemisphereLight(),
    renderer: bundle.renderer,
    sky: sceneBundle.scene.getObjectByName('sky') as THREE.Mesh | undefined
  })))

  progress(0.9, 'warming up')
  const rig = new CameraRig(canvas.clientWidth / Math.max(1, canvas.clientHeight))
  motionAllowed = params.get('motion') !== 'off'
  rig.shakeStrength = motionAllowed ? 1 : 0
  // Post-processing compiles pipelines on first use. On a driver that stalls,
  // that await can sit there forever; bloom is a luxury, not a requirement.
  const post = profile.bloom
    ? await optional('bloom', () => Promise.race([
        createPost(bundle.renderer as unknown, sceneBundle.scene, rig.camera),
        new Promise<null>((resolve) => setTimeout(() => {
          console.warn('[apex] post-processing took too long, continuing without bloom')
          resolve(null)
        }, 8000))
      ]))
    : null
  const profiler = new Profiler(document.getElementById('hud') as HTMLElement)
  const input = new InputState(canvas)
  if (prefersTouch()) {
    createTouchControls(input, document.body)
    document.body.classList.add('is-touch')
  }
  const metrics = new Metrics(16.67)
  const jitter = new JitterMeter()
  const effects = new EffectTimings()
  const clock = new FixedStepClock(60)

  // Audio needs a user gesture before it may start. Any key or click will do.
  const sfx = new Sfx()
  const audio = new AudioDirector(sfx)
  const powers = new PowerRuntime(particles, physics, sfx, profile.particlesPerCast)

  // --- ability bar ---------------------------------------------------------
  // Five slots, always on screen: what you have, what is selected, what is on
  // cooldown, and what is still locked. The game should not need a manual.
  const powerBar = document.getElementById('powers')
  const powerDesc = document.getElementById('power-desc')
  const slots: Array<{ root: HTMLElement; cooldown: HTMLElement; name: HTMLElement }> = []
  if (powerBar) {
    for (let i = 0; i < powers.abilities.length; i++) {
      const ability = powers.abilities[i]
      const root = document.createElement('div')
      root.className = 'slot'
      const key = document.createElement('span')
      key.className = 'slot__key'
      key.textContent = String(i + 1)
      const name = document.createElement('span')
      name.className = 'slot__name'
      name.textContent = ability.short
      root.title = ability.description
      const cooldown = document.createElement('span')
      cooldown.className = 'slot__cd'
      root.append(key, name, cooldown)
      powerBar.append(root)
      slots.push({ root, cooldown, name })
    }
  }
  // Sound behind terrain is duller, not just quieter. The query world already
  // answers line-of-sight for the camera, so it answers it for the mix too.
  sfx.occludeTest = (x: number, z: number) => {
    if (!query?.ready) return true
    const from = sceneBundle.player.position
    const dx = x - from.x
    const dz = z - from.z
    const distance = Math.hypot(dx, dz) || 1
    const hit = query.cast(from.x, from.y + 1.2, from.z, dx / distance, 0, dz / distance, distance - 1)
    return !hit
  }

  // The same ray that dulls sound behind terrain decides whether an NPC can
  // see the player at all. Without it the brain is handed a distance and
  // chases through hills.
  npcs.sightTest = (x: number, z: number) => {
    if (!query?.ready) return true
    const from = sceneBundle.player.position
    const dx = x - from.x
    const dz = z - from.z
    const distance = Math.hypot(dx, dz) || 1
    const hit = query.cast(from.x, from.y + 1.2, from.z, dx / distance, 0, dz / distance, distance - 1)
    return !hit
  }

  powers.onBlast = (x, y, z, radius, strength) => {
    npcs.applyBlast(x, y, z, radius, strength)
    // Large tier: a blast is the loudest thing in the game, so it gets the
    // biggest shove and a short freeze.
    rig.shake(0.55)
    hitStop(0.07)
  }

  // Rewards are the progression: a mission is how an ability is earned.
  missions.onComplete = (mission) => {
    if (mission.reward.unlock) {
      powers.unlock(mission.reward.unlock)
      toast(`${mission.title} — unlocked ${mission.reward.unlock}`)
    } else {
      toast(`mission complete — ${mission.title}`)
    }
    sfx.play('spawn')
  }
  // --- comfort: zoom, HUD, restart -----------------------------------------
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      rig.zoom(Math.sign(e.deltaY) * 0.9)
    },
    { passive: false }
  )

  const hud = document.getElementById('hud')
  // A debug panel is useful on a desktop and a nuisance on a phone: start it
  // collapsed when the viewport is narrow or the pointer is coarse.
  const compact = window.matchMedia('(max-width: 760px), (pointer: coarse)').matches
  if (compact && hud) hud.classList.add('hud--collapsed')
  let hudVisible = !compact
  const syncStrip = (): void => {
    document.body.classList.toggle('hud-collapsed', !hudVisible)
  }
  const toggleHud = (): void => {
    hudVisible = !hudVisible
    hud?.classList.toggle('hud--collapsed', !hudVisible)
    syncStrip()
    toast(hudVisible ? 'hud on' : 'hud off — H to restore')
  }
  syncStrip()

  // --- end of run ----------------------------------------------------------
  const endingEl = document.getElementById('ending') as HTMLElement | null
  let endingShown = false
  const runStarted = performance.now()

  const showEnding = (): void => {
    if (!endingEl || endingShown) return
    endingShown = true

    const seconds = Math.round((performance.now() - runStarted) / 1000)
    const minutes = Math.floor(seconds / 60)
    const set = (id: string, value: string): void => {
      const el = document.getElementById(id)
      if (el) el.textContent = value
    }
    set('e-time', `${minutes}:${String(seconds % 60).padStart(2, '0')}`)
    set('e-xp', String(missions.state.xp))
    set('e-powers', `${powers.abilities.length - powers.lockedIds.length} / ${powers.abilities.length}`)
    set('e-ko', String(npcs.knockedOut))
    set('e-dist', `${Math.round(save.stats.distance)} m`)

    endingEl.hidden = false
    sfx.play('spawn')
  }

  document.getElementById('e-again')?.addEventListener('click', () => {
    if (endingEl) endingEl.hidden = true
    endingShown = false
    restart()
  })
  document.getElementById('e-stay')?.addEventListener('click', () => {
    if (endingEl) endingEl.hidden = true
  })

  const applySave = (loaded: typeof save): void => {
    missions.restore(loaded.progress)
    powers.restore(loaded.progress.unlocked)
    playerHp = loaded.health
    if (dayNight) dayNight.time = loaded.sky.time
    weather?.set(loaded.sky.weather as WeatherKind)
    audio.setWeather(loaded.sky.weather)
  }

  const captureSave = (): typeof save => {
    save.player = {
      x: physics.ready ? physics.state.x + originX : save.player.x,
      y: physics.ready ? physics.state.y : save.player.y,
      z: physics.ready ? physics.state.z + originZ : save.player.z,
      yaw: input.yaw,
      pitch: input.pitch
    }
    save.world = { seed: SEED, originX, originZ }
    save.progress = {
      completed: [...missions.state.completed],
      xp: missions.state.xp,
      unlocked: [...missions.state.unlocked]
    }
    save.sky = { time: dayNight ? dayNight.time : 0.34, weather: weather?.kind ?? 'clear' }
    save.health = playerHp
    save.stats.seconds += 1
    return save
  }

  const restart = (): void => {
    SaveSystem.clear()
    save = emptySave(SEED, spawn)
    applySave(save)
    endingShown = false
    if (endingEl) endingEl.hidden = true
    playerHp = 100
    knockedOut = false
    invulnerable = 0
    dodgeCooldown = 0
    missions.reset()
    powers.resetLocks()
    npcs.relocate(spawn.x, spawn.z)
    physics.teleport(spawn.x, spawn.z)
    rig.snap()
    firstSync = true
    toast('run restarted')
    sfx.play('toggle')
  }

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyH') toggleHud()
    if (e.code === 'KeyR' && !e.repeat) restart()
  })

  const startAudio = (): void => {
    audio.start()
    audio.setWeather(weather?.kind ?? 'clear')
  }
  window.addEventListener('keydown', startAudio, { once: true })
  window.addEventListener('pointerdown', startAudio, { once: true })

  // --- persistence -------------------------------------------------------
  // Restore where the player was, in world coordinates: the origin rebase moves
  // the frame underneath them, so origin-relative numbers would be wrong here.
  let save = SaveSystem.read(SEED, physics.spawn) ?? emptySave(SEED, physics.spawn)
  if (SaveSystem.lastLoadTooNew) {
    // Say it out loud. Silently starting fresh would look like lost progress.
    toast('this save is from a newer build — starting fresh, your old save is untouched')
  }
  if (save.player.x !== physics.spawn.x || save.player.z !== physics.spawn.z) {
    physics.teleport(save.player.x, save.player.z)
    input.yaw = save.player.yaw
    input.pitch = save.player.pitch
  }
  let saveTimer = 0

  // Netcode harness: two cores, simulated latency, measured corrections. Off by
  // default; `?net=1` turns it on and the HUD reports what it costs.
  const net = params.has('net') ? createNetHarness({ latencyMs: 60 }) : null

  const stateBuf = new Float32Array(STATE_LEN)
  const targetPos = new THREE.Vector3()
  let firstSync = true
  let simMs = 0
  let lastFrameAt = performance.now()

  // --- floating origin -----------------------------------------------------
  // Physics and rendering both work in origin-relative coordinates. When the
  // player travels far enough, everything is translated back to zero so f32
  // precision never has to represent a kilometre-scale position.
  let originX = 0
  let originZ = 0
  let rebases = 0

  const applyRebase = (px: number, pz: number): void => {
    const nx = Math.round(px)
    const nz = Math.round(pz)
    const dx = nx - originX
    const dz = nz - originZ
    originX = nx
    originZ = nz
    rebases++
    jitter.reset()
    streamer.rebase(dx, dz)
    physics.rebase(dx, dz)
    sceneBundle.obstacles.position.set(-originX, 0, -originZ)
  }

  // FPS from the median of the last 30 frame deltas. An exponential average
  // lags badly on a slow machine and would report a comfortable 60 while the
  // page crawls — the HUD must not flatter us.
  let firstFrameDone = false
  // One object reused for every per-frame consumer. Six object literals a frame
  // is six young-generation allocations a frame, and the performance skill's
  // steady-state target is zero.
  const playerAt = { x: 0, y: 0, z: 0 }
  const playerAtXZ = { x: 0, z: 0 }
  const frameDeltas = new Float32Array(30)
  let frameDeltaCursor = 0
  let frameDeltaCount = 0
  let fps = 60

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
    if (e.code >= 'Digit1' && e.code <= 'Digit5') {
      powers.select(Number(e.code.slice(5)) - 1)
    }
    if (e.code === 'KeyL') {
      // Cycle quality and persist it. Takes effect on reload: terrain LOD is
      // baked into the streamer at boot, and pretending otherwise would be a lie.
      const order: Quality[] = ['low', 'medium', 'high']
      const next = order[(order.indexOf(quality) + 1) % order.length]
      writeQualityOverride(next)
      console.info('[apex] quality saved as', next, '— reload to apply')
      toast(`quality: ${next} (reload to apply)`)
    }
    if (e.code === 'KeyN') {
      const kind = weather?.cycle() ?? null
      if (kind) {
        audio.setWeather(kind)
        console.info('[apex] weather →', kind)
      }
    }
    if (e.code === 'KeyQ') powers.cycle(-1)
    if (e.code === 'KeyE') powers.cycle(1)
    if (e.code === 'KeyM') {
      const muted = audio.toggle()
      if (muted) sfx.setMuted(true)
    }
    if (e.code === 'KeyR') {
      sim.reset()
      physics.reset()
      metrics.reset()
      jitter.reset()
      firstSync = true
    }
  })

  // Cast on left click once the pointer is locked, so the first click still
  // grabs the mouse instead of firing into the menu.
  canvas.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return
    if (document.pointerLockElement !== canvas) return
    const cp = Math.cos(input.pitch)
    powers.cast({
      origin: {
        x: sceneBundle.player.position.x,
        y: sceneBundle.player.position.y + 0.35,
        z: sceneBundle.player.position.z
      },
      direction: {
        x: -Math.sin(input.yaw) * cp,
        y: Math.sin(input.pitch),
        z: -Math.cos(input.yaw) * cp
      }
    })
  })

  let raf = 0
  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame)
    const cpuStart = performance.now()
    const frameDelta = Math.max(0, now - lastFrameAt)
    lastFrameAt = now
    const dt = Math.min(0.1, frameDelta / 1000)

    // --- fixed-step simulation ---
    // The clock is always drained so the accumulator does not bank a huge dt,
    // but no steps run while a hit-stop is active.
    const rawSteps = clock.advance(now)
    const frozen = performance.now() < hitStopUntil
    const steps = frozen ? 0 : rawSteps
    const bits = input.sample()
  lastBits = bits
  // Edges are consumed by the first sim step, so read them here.
  const dodgePressed = input.pressed(INPUT.DODGE)
    for (let i = 0; i < steps; i++) {
      const t0 = performance.now()
      sim.tick(bits, input.yaw, FIXED_DT)
      simMs += performance.now() - t0
      sim.read(stateBuf)
      physics.step(
        FIXED_DT,
        stateBuf[SVX],
        stateBuf[SVY],
        stateBuf[SVZ],
        (stateBuf[SBITS] & STATE.FLYING) !== 0
      )
      net?.step(bits, input.yaw, FIXED_DT)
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

    const px = sceneBundle.player.position.x
    const pz = sceneBundle.player.position.z

    // Step-versus-render disagreement, in metres. Batch 3's gate.
    jitter.push(px, pz, physics.state.x, physics.state.z)

    // --- floating origin ---
    if (Math.abs(px + originX) > REBASE_DISTANCE || Math.abs(pz + originZ) > REBASE_DISTANCE) {
      applyRebase(px, pz)
    }

    // --- terrain streaming (world coordinates) ---
    streamer.update(px + originX, pz + originZ)
    scatter?.update(px + originX, pz + originZ)
    query?.follow(px + originX, pz + originZ)

    sceneBundle.player.rotation.y = input.yaw

    const playerSpeed = Math.hypot(stateBuf[SVX], stateBuf[SVZ])
    playerAt.x = px
    playerAt.y = sceneBundle.player.position.y
    playerAt.z = pz
    playerAtXZ.x = px + originX
    playerAtXZ.z = pz + originZ

    effects.measure('ai', () => npcs.update(dt, playerAt, playerSpeed))
    const tension = director.update(
      playerSpeed,
      sceneBundle.player.position.y,
      powers.state.casts,
      dt
    )
    sfx.setTension(Math.max(tension, sfx.tension * 0.98))
    // Dodge: a short burst along the current heading, with i-frames and a
    // cooldown. It is the one defensive move the player has.
    dodgeCooldown = Math.max(0, dodgeCooldown - dt)
    invulnerable = Math.max(0, invulnerable - dt)
    // Edge, not held: holding the key must not dodge again every cooldown.
    if (dodgePressed && dodgeCooldown === 0 && !knockedOut) {
      dodges++
      dodgeCooldown = 0.9
      invulnerable = 0.35
      const fx = -Math.sin(input.yaw)
      const fz = -Math.cos(input.yaw)
      sim.push(fx * 15, 2.5, fz * 15)
      sfx.play('whoosh')
      rig.shake(0.14) // small tier: a dodge is a move, not an impact
    }

    // Health regenerates only after a few seconds without being hit, so a
    // crowd cannot be out-waited by standing still.
    sinceDamage += dt
    if (sinceDamage > 4 && playerHp < 100) {
      playerHp = Math.min(100, playerHp + 9 * dt)
    }

    // The last mission finishing is the end of the run.
    if (!missions.state.active && missions.state.completed.length > 0) showEnding()

    missions.update({
      // The physics position, not the rendered one: the render lerps, and a
      // mission that asks "are you above 120 m" should not be answered by a
      // number that is still catching up.
      player: {
        x: px + originX,
        y: physics.ready ? physics.state.y : sceneBundle.player.position.y,
        z: pz + originZ
      },
      alerted: npcs.alerted,
      defeated: npcs.knockedOut,
      dt
    })
    // Keep people near the player. A fixed population around the spawn leaves
    // an empty world three kilometres out.
    // Re-home from the *authoritative* position, not the rendered one: during a
    // teleport the render position lerps across the map, and re-homing mid-lerp
    // strands the crowd a hundred metres off the destination.
    const worldPx = physics.ready ? physics.state.x + originX : px + originX
    const worldPz = physics.ready ? physics.state.z + originZ : pz + originZ
    if (npcs.distanceFromCentre(worldPx, worldPz) > 220) {
      npcs.relocate(worldPx, worldPz)
    }

    // Point the beacon at the active objective, in world coordinates.
    const objective = missions.objective(playerAtXZ)
    if (objective && objective.x !== null && objective.z !== null) {
      marker?.setTarget(objective.x, objective.z, groundY(objective.x, objective.z))
    } else {
      marker?.setTarget(null, null, 0)
    }
    marker?.update(dt, playerAtXZ)

    effects.measure('powers', () => powers.update(dt))
    effects.measure('particles', () => particles?.update(dt))
    effects.measure('sky', () => dayNight?.update(dt))
    effects.measure('weather', () =>
      weather?.update(dt, playerAt)
    )
    effects.measure('water', () => water?.update(dt, playerAt))

    sceneBundle.character.update(dt, {
      speed: Math.hypot(stateBuf[SVX], stateBuf[SVZ]),
      flying: (stateBuf[SBITS] & STATE.FLYING) !== 0,
      grounded: (stateBuf[SBITS] & STATE.GROUNDED) !== 0,
      vertical: stateBuf[SVY]
    })

    sim.read(stateBuf)
    audio.update(
      dt,
      playerAt,
      { x: stateBuf[SVX], y: stateBuf[SVY], z: stateBuf[SVZ] },
      stateBuf[SBITS],
      input.yaw
    )

    rig.update(
      px,
      sceneBundle.player.position.y,
      pz,
      input.yaw,
      input.pitch,
      dt,
      query,
      stateBuf[SVX],
      stateBuf[SVZ]
    )

    // The sky dome is a sphere of radius 900 sitting at the origin. Fly above
    // it, or walk far enough from the origin, and you leave it — which shows as
    // a hard edge across the sky and then nothing. A dome follows the camera.
    const sky = sceneBundle.scene.getObjectByName('sky')
    if (sky) sky.position.copy(rig.camera.position)

    // The shadow camera follows the player, so the map stays tight.
    if (profile.shadowMapSize > 0) {
      const sunDir = dayNight ? dayNight.direction() : new THREE.Vector3(0.5, 0.8, 0.3)
      sceneBundle.sun.position.set(
        px + sunDir.x * 120,
        sceneBundle.player.position.y + sunDir.y * 120,
        pz + sunDir.z * 120
      )
      sceneBundle.sun.target.position.set(px, sceneBundle.player.position.y, pz)
      sceneBundle.sun.target.updateMatrixWorld()
    }

    // The first frames are where a bad shader shows up. A throw here used to
    // kill the loop and leave a frozen canvas; now it takes the WebGL2 path.
    if (!firstFrameDone) {
      try {
        effects.measure('render', () => {
          if (post) post.render()
          else bundle.renderer.render(sceneBundle.scene, rig.camera)
        })
        firstFrameDone = true
      } catch (err) {
        console.error('[apex] first frame failed', err)
        if (params.get('backend') !== 'webgl2' && fallBackToWebGL2(err)) return
        throw err
      }
    } else {
      effects.measure('render', () => {
        if (post) post.render()
        else bundle.renderer.render(sceneBundle.scene, rig.camera)
      })
    }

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

    // Ability bar: selection, locks, cooldowns, and one line of explanation.
    for (let i = 0; i < slots.length; i++) {
      const ability = powers.abilities[i]
      const slot = slots[i]
      const locked = powers.isLocked(ability.id)
      slot.root.classList.toggle('is-locked', locked)
      slot.root.classList.toggle('is-selected', !locked && powers.state.selected === i)
      const remaining = powers.state.cooldowns[ability.id] ?? 0
      const total = ability.cooldownMs / 1000
      slot.cooldown.style.width = total > 0 ? `${Math.min(100, (remaining / total) * 100)}%` : '0%'
    }
    if (powerDesc) {
      const current = powers.abilities[powers.state.selected]
      powerDesc.textContent = current
        ? `${current.name} — ${current.description}`
        : 'no ability selected'
    }

    // The strip duplicates the three things a player needs when the panel is
    // folded away: health, where to go, and what is in hand.
    if (!hudVisible) {
      const hpEl = document.getElementById('s-hp')
      const objEl = document.getElementById('s-obj')
      const powEl = document.getElementById('s-power')
      if (hpEl) {
        hpEl.textContent = String(Math.round(playerHp))
        hpEl.classList.toggle('low', playerHp <= 30)
      }
      if (objEl) {
        const o = missions.objective(playerAtXZ)
        objEl.textContent = o
          ? `${o.title}${o.distance !== null ? ` ${Math.round(o.distance)} m` : ''}`
          : 'complete'
      }
      if (powEl) powEl.textContent = powers.abilities[powers.state.selected]?.short ?? '—'
    }

    if (hudVisible) profiler.update(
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
        drawCallBudget: budget,
        chunks: streamer.stats.resident,
        chunkBuildMs: streamer.stats.lastBuildMs,
        anim: sceneBundle.character.state,
        activeBodies: physics.activeBodies,
        sleepingBodies: physics.sleepingBodies,
        jitterMm: jitter.mean * 1000,
        power: powers.abilities[powers.state.selected]?.name ?? '—',
        energy: powers.state.energy,
        maxEnergy: powers.state.maxEnergy,
        particles: particles?.spawned ?? 0,
        phase: `${dayNight ? dayNight.moment : 'day'} · ${weather?.kind ?? 'clear'}`,
        objective: (() => {
          const o = missions.objective(playerAtXZ)
          if (!o) return 'all missions complete'
          const where = o.distance !== null ? ` · ${Math.round(o.distance)} m` : ` · ${Math.round(o.progress * 100)}%`
          return `${o.title}${where}`
        })(),
        xp: missions.state.xp,
        powersUnlocked: powers.abilities.length - powers.lockedIds.length,
        npcs: npcs.count,
        alerted: npcs.alerted,
        health: playerHp,
        dodge: dodgeCooldown,
        tension: Math.round(tension * 100) / 100,
        scatter: scatter ? `${scatter.stats.trees}t ${scatter.stats.rocks}r` : 'unavailable',
        water: water ? `${water.stats.lastMs.toFixed(1)} ms` : 'unavailable',
        net: net
          ? `res ${(net.stats.meanResidual * 100).toFixed(1)} cm · lead ${net.stats.meanLead.toFixed(2)} m`
          : 'off',
        quality,
        bootMs: BOOT_DONE ? BOOT_DONE - BOOT_START : 0,
        fxWorst: effects.worst
      },
      now
    )
    saveTimer += dt
    if (saveTimer > 15) {
      saveTimer = 0
      captureSave()
      save.player = {
        x: px + originX,
        y: sceneBundle.player.position.y,
        z: pz + originZ,
        yaw: input.yaw,
        pitch: input.pitch
      }
      save.settings = { ...save.settings, volume: sfx.volume, muted: sfx.muted }
      save.stats = {
        distance: save.stats.distance + Math.hypot(stateBuf[SVX], stateBuf[SVZ]) * dt * steps,
        maxAltitude: Math.max(save.stats.maxAltitude, sceneBundle.player.position.y),
        seconds: save.stats.seconds + dt
      }
      SaveSystem.write(save)
    }

    simMs = 0
  }

  window.clearTimeout(bootWatchdog)
  BOOT_DONE = performance.now()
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

  window.__APEX = {
    backend: bundle.backend,
    core: sim.backend,
    adapter: bundle.adapterInfo,
    quality: quality,
    terrainBackend: terrainSource.backend,
    terrainMaterial: terrainMaterial.nodeBased ? 'tsl' : 'standard',
    groundMaterialError: terrainMaterial.error ?? null,
    rendererInitMs: bundle.initMs,
    physicsBuildMs: physics.buildMs,
    colliders: physics.colliderCount,
    chunks: () => ({ ...streamer.stats }),
    resetChunkStats: () => streamer.resetStats(),
    benchChunks: (n?: number) => streamer.benchBuild(n),
    heightAt: (x: number, z: number) => terrainSource.height(SEED, x, z),
    origin: () => ({ x: originX, z: originZ, rebases }),
    teleport: (x: number, z: number, y?: number) => {
      physics.teleport(x, z, y)
      // The camera is smoothed; without this it flies across the level instead
      // of arriving.
      rig.snap()
    },
    rebaseNow: () => applyRebase(sceneBundle.player.position.x, sceneBundle.player.position.z),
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
      jitter.reset()
      firstSync = true
    },
    stop: () => cancelAnimationFrame(raf),
    parity: () => runParityCheck(),
    audio: () => ({ muted: sfx.muted, bed: audio.currentBed, tension: sfx.tension }),
    anim: () => ({ state: sceneBundle.character.state, weights: { ...sceneBundle.character.weights } }),
    jitter: () => ({ meanMm: jitter.mean * 1000, peakMm: jitter.peak * 1000 }),
    bodies: () => ({ active: physics.activeBodies, sleeping: physics.sleepingBodies }),
    powers: () => ({
      selected: powers.abilities[powers.state.selected]?.id ?? null,
      energy: powers.state.energy,
      cooldowns: { ...powers.state.cooldowns },
      casts: powers.state.casts,
      lastImpulse: physics.lastImpulse
    }),
    particles: () => ({ capacity: particles?.capacity ?? 0, spawned: particles?.spawned ?? 0 }),
    qualityInfo: () => ({ quality, source: qualitySource, profile }),
    effects: () => ({
      worst: effects.worst,
      total: effects.total,
      all: ['sky', 'weather', 'water', 'ai', 'particles', 'powers', 'render'].map((name) => ({
        name,
        ms: effects.get(name)
      }))
    }),
    bootMs: () => (BOOT_DONE ? BOOT_DONE - BOOT_START : performance.now() - BOOT_START),
    setQuality: (next: string) => {
      writeQualityOverride(next as Quality)
      return { saved: next, profiles: Object.keys(PROFILES) }
    },
    scatter: () => (scatter ? { ...scatter.stats } : { trees: 0, rocks: 0, builds: 0, buildMs: 0 }),
    marker: () => ({ visible: marker?.visible ?? false }),
    waterInfo: () => (water ? { ...water.stats } : { lastMs: 0, updates: 0, maxMs: 0, hz: 0 }),
    net: () => (net ? { ...net.stats } : null),
    missions: () => ({
      active: missions.state.active?.id ?? null,
      title: missions.state.active?.title ?? null,
      progress: missions.state.progress,
      completed: [...missions.state.completed],
      remaining: missions.remaining,
      xp: missions.state.xp,
      unlocked: [...missions.state.unlocked],
      objective: missions.objective({ x: sceneBundle.player.position.x + originX, z: sceneBundle.player.position.z + originZ })
    }),
    powersAvailable: () => ({
      selected: powers.abilities[powers.state.selected]?.id ?? null,
      locked: powers.lockedIds,
      unlocked: powers.abilities.length - powers.lockedIds.length
    }),
    health: () => ({ hp: Math.round(playerHp), knockedOut }),
    dodges: () => dodges,
    lastBits: () => lastBits,
    npcs: () => ({
      count: npcs.count,
      alerted: npcs.alerted,
      standing: npcs.standing,
      knockedOut: npcs.knockedOut,
      states: npcs.npcs.map((n) => n.state),
      snapshot: npcs.snapshot(),
      director: { tension: director.tension, spawnRate: director.spawnRate }
    }),
    // Direct hook for the browser suite: the cast path is aim-dependent, and a
    // test that depends on where a ray happened to land proves nothing.
    blastAt: (x: number, z: number, radius = 6, strength = 4000) =>
      npcs.applyBlast(x, window.__APEX?.physics().y ?? 0, z, radius, strength),
    hudWrites: () => ({ written: profiler.writes, skipped: profiler.skips }),
    degraded: () => [...degraded],
    motion: (on?: boolean) => {
      if (typeof on === 'boolean') {
        motionAllowed = on
        rig.shakeStrength = on ? 1 : 0
        if (!on) hitStopUntil = 0
      }
      return { allowed: motionAllowed, shakeStrength: rig.shakeStrength }
    },
    trauma: () => rig.traumaNow,
    dodgeState: () => ({ cooldown: +dodgeCooldown.toFixed(2), invulnerable: +invulnerable.toFixed(2) }),
    cameraInfo: () => {
      const c = rig.camera.position
      const p = physics.state
      return {
        x: +c.x.toFixed(2),
        y: +c.y.toFixed(2),
        z: +c.z.toFixed(2),
        distanceFromPlayer: +Math.hypot(c.x - p.x, c.z - p.z).toFixed(2),
        pitch: +input.pitch.toFixed(3)
      }
    },
    endingVisible: () => endingShown,
    showEnding: () => {
      showEnding()
      return endingShown
    },
    save: () => {
      captureSave()
      return SaveSystem.write(save)
    },
    restart: () => {
      restart()
      return true
    },
    hudVisible: () => hudVisible,
    setTime: (t: number) => {
      if (dayNight) dayNight.time = Math.min(1, Math.max(0, t))
      return dayNight?.moment ?? null
    },
    lighting: () => ({
      sunIntensity: +sceneBundle.sun.intensity.toFixed(3),
      sunColour: `#${sceneBundle.sun.color.getHexString()}`,
      exposure: +bundle.renderer.toneMappingExposure.toFixed(3),
      moment: dayNight ? dayNight.moment : 'day',
      time: dayNight ? +dayNight.time.toFixed(3) : 0
    }),
    atmosphere: () => ({
      timeOfDay: dayNight ? +dayNight.time.toFixed(3) : null,
      phase: dayNight ? dayNight.phase : null,
      weather: weather?.kind ?? 'clear',
      post: post?.enabled ?? false,
      seaLevel: 0.15
    }),
    setWeather: (kind: string) => {
      weather?.set(kind as WeatherKind)
      audio.setWeather(kind)
      return weather?.kind ?? 'clear'
    },
    cast: (index?: number) => {
      if (typeof index === 'number') powers.select(index)
      const cp = Math.cos(input.pitch)
      return powers.cast({
        origin: {
          x: sceneBundle.player.position.x,
          y: sceneBundle.player.position.y + 0.35,
          z: sceneBundle.player.position.z
        },
        direction: {
          x: -Math.sin(input.yaw) * cp,
          y: Math.sin(input.pitch),
          z: -Math.cos(input.yaw) * cp
        }
      })
    },
    // Inspection hook: drop a humanoid in front of the player so a screenshot
    // can show what the figure actually looks like from the normal camera.
    previewFigure: (yaw = 0, distance = 4) => {
      const p = physics.state
      const fx = -Math.sin(input.yaw)
      const fz = -Math.cos(input.yaw)
      const geo = buildHumanoid()
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(p.x + fx * distance, p.y - 1, p.z + fz * distance)
      mesh.rotation.y = yaw
      mesh.castShadow = true
      mesh.name = 'preview-figure'
      sceneBundle.scene.add(mesh)
      return { x: +mesh.position.x.toFixed(1), z: +mesh.position.z.toFixed(1) }
    },
    debug: { scene: sceneBundle.scene, renderer: bundle.renderer, camera: rig.camera, player: sceneBundle.player, physics, sim, streamer }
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
  // A GPU-path failure gets one automatic retry on the backend that works.
  if (params.get('backend') !== 'webgl2' && fallBackToWebGL2(err)) return
  const message = err instanceof Error ? err.message : String(err)
  // The two failures a real person hits, said in words rather than in a stack
  // trace. Anything else is a bug and gets shown as one.
  if (/WebGL|WebGPU|GPUAdapter|gpu/i.test(message)) {
    fail('This browser could not start the 3D renderer. Reloading without the GPU path usually fixes it.', message)
  } else if (/wasm|WebAssembly/i.test(message)) {
    fail('The simulation module could not be loaded. Reload, or check that nothing is blocking the download.', message)
  } else {
    fail('The game could not start.', message)
  }
})

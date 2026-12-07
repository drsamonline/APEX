/**
 * Physics worker — owns collision resolution, never owns time.
 *
 * The page sends exactly one `step` per fixed tick at 1/60 s and the worker
 * answers with the resolved transform. No `setInterval`, no internal
 * accumulator, no rendering: the one-clock rule from the Blueprint.
 *
 * Batch 2 adds terrain. A Rapier heightfield follows the player, rebuilt when
 * they leave the middle of the region, and the props are seated on the same
 * height function the renderer draws.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS } from './constants'
import type { FromWorker, ToWorker } from './protocol'
import { generateLayout } from '../world/layout'
import { loadTerrainSource, terrainSourceSync, type TerrainSource } from '../world/terrain-source'
import { setWasmBase } from '../sim/wasm-module'

interface WorkerScope {
  postMessage(message: FromWorker): void
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null
}

const scope = self as unknown as WorkerScope

/** Side length of the terrain collider region, in metres. */
const REGION = 640
/** Cells per side of the heightfield. Higher is more accurate and slower. */
const REGION_RES = 160

let world: RAPIER.World | null = null
let body: RAPIER.RigidBody | null = null
let collider: RAPIER.Collider | null = null
let controller: RAPIER.KinematicCharacterController | null = null
let spawn = { x: 0, y: 3.2, z: 6 }
let colliderCount = 0
let lastGrounded = false

let source: TerrainSource | null = null
let seed = 0xa9e7
let terrainBody: RAPIER.RigidBody | null = null
let terrainCentre = { x: Number.NaN, z: Number.NaN }
let terrainBuilds = 0
let terrainBuildMs = 0
let propBodies: RAPIER.RigidBody[] = []

/**
 * Dynamic props and their activation radius.
 *
 * Rapier has no per-body "skip this step": every body in the world is stepped.
 * The cheap approximation that actually works is sleeping — a body that is far
 * from the player is put to sleep, which costs no solver work and keeps its
 * transform frozen until it is woken. That is the physics LOD the Blueprint
 * asks for, expressed in the one mechanism Rapier gives us.
 */
interface DynamicProp {
  body: RAPIER.RigidBody
  awake: boolean
}
let dynamicProps: DynamicProp[] = []
let activeBodies = 0
let sleepingBodies = 0
const ACTIVATION_RADIUS = 55

function quat(yaw: number, tilt: number): { x: number; y: number; z: number; w: number } {
  const hy = yaw * 0.5
  const hx = tilt * 0.5
  const cy = Math.cos(hy)
  const sy = Math.sin(hy)
  const cx = Math.cos(hx)
  const sx = Math.sin(hx)
  return { x: cy * sx, y: sy * cx, z: -sy * sx, w: cy * cx }
}

/** Height of the terrain at a world position, or 0 before the source loads. */
function groundY(x: number, z: number): number {
  const s = source ?? terrainSourceSync()
  return s.height(seed, x, z)
}

function buildTerrain(cx: number, cz: number): void {
  if (!world || !source) return
  const t0 = performance.now()

  if (terrainBody) {
    world.removeRigidBody(terrainBody)
    terrainBody = null
  }

  const n = REGION_RES
  const step = REGION / n
  const half = REGION / 2
  // Rapier's heightfield is indexed [xIndex * (n + 1) + zIndex] — measured, not
  // guessed. Transposing this mirrors the collision surface across the diagonal
  // and the player falls through hills that look solid.
  const heights = new Float32Array((n + 1) * (n + 1))
  for (let xi = 0; xi <= n; xi++) {
    const x = cx - half + xi * step
    for (let zi = 0; zi <= n; zi++) {
      const z = cz - half + zi * step
      heights[xi * (n + 1) + zi] = source.height(seed, x, z)
    }
  }

  terrainBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(cx, 0, cz))
  world.createCollider(
    RAPIER.ColliderDesc.heightfield(n, n, heights, { x: REGION, y: 1, z: REGION })
      .setFriction(0.95)
      .setRestitution(0.0),
    terrainBody
  )

  terrainCentre = { x: cx, z: cz }
  terrainBuilds++
  terrainBuildMs = performance.now() - t0
}

/** Keep the heightfield under the player; rebuild only when they leave the middle. */
function ensureTerrain(px: number, pz: number): void {
  const drift = Math.max(Math.abs(px - terrainCentre.x), Math.abs(pz - terrainCentre.z))
  if (Number.isFinite(drift) && drift < REGION * 0.2) return
  const cell = REGION * 0.5
  buildTerrain(Math.round(px / cell) * cell, Math.round(pz / cell) * cell)
}

function buildDynamicProps(): void {
  if (!world) return
  const rng = { s: 0x51ed270b }
  const rand = (): number => {
    // xorshift32, matching world/rng.ts so the layout is reproducible
    rng.s ^= rng.s << 13
    rng.s >>>= 0
    rng.s ^= rng.s >>> 17
    rng.s ^= rng.s << 5
    rng.s >>>= 0
    return rng.s / 4294967296
  }
  for (let i = 0; i < 48; i++) {
    const a = rand() * Math.PI * 2
    const r = 6 + rand() * 46
    const x = spawn.x + Math.cos(a) * r
    const z = spawn.z + Math.sin(a) * r
    const half = 0.28 + rand() * 0.22
    const y = groundY(x, z) + half + 0.6 + rand() * 2
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setLinearDamping(0.12)
        .setAngularDamping(0.4)
    )
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(half, half, half).setDensity(180).setFriction(0.85).setRestitution(0.12),
      body
    )
    dynamicProps.push({ body, awake: true })
  }
  activeBodies = dynamicProps.length
}

/**
 * Wake what is near the player, sleep what is not. Called once per fixed step.
 * The hysteresis (wake inside R, sleep outside 1.15 R) stops a body on the
 * boundary from flickering between states every frame.
 */
function updateActivation(px: number, pz: number): void {
  let awake = 0
  for (const prop of dynamicProps) {
    const t = prop.body.translation()
    const d = Math.hypot(t.x - px, t.z - pz)
    if (d < ACTIVATION_RADIUS) {
      if (!prop.awake) {
        prop.body.wakeUp()
        prop.awake = true
      }
      awake++
    } else if (d > ACTIVATION_RADIUS * 1.15) {
      if (prop.awake) {
        prop.body.sleep()
        prop.awake = false
      }
    } else if (prop.awake) {
      awake++
    }
  }
  activeBodies = awake
  sleepingBodies = dynamicProps.length - awake
}

function buildProps(): void {
  if (!world) return
  for (const rb of propBodies) world.removeRigidBody(rb)
  propBodies = []
  for (const o of generateLayout(seed, groundY, { x: spawn.x, z: spawn.z })) {
    const rb = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(o.x, o.y, o.z).setRotation(quat(o.yaw, o.tilt))
    )
    world.createCollider(RAPIER.ColliderDesc.cuboid(o.hx, o.hy, o.hz), rb)
    propBodies.push(rb)
  }
  colliderCount = propBodies.length + 1
}

async function init(
  initSeed: number,
  gravity: number,
  baseUrl: string,
  requestedSpawn: { x: number; z: number }
): Promise<void> {
  const t0 = performance.now()
  setWasmBase(baseUrl)
  await RAPIER.init()
  seed = initSeed
  source = await loadTerrainSource()

  // The page already searched for a spawn; the worker uses the same point so the
  // props, the colliders and the player all agree on where the world begins.
  spawn = { x: requestedSpawn.x, y: groundY(requestedSpawn.x, requestedSpawn.z) + 2.5, z: requestedSpawn.z }

  world = new RAPIER.World({ x: 0, y: gravity, z: 0 })
  world.timestep = 1 / 60

  buildTerrain(spawn.x, spawn.z)
  buildProps()
  buildDynamicProps()

  body = world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y, spawn.z)
  )
  collider = world.createCollider(
    RAPIER.ColliderDesc.capsule(CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS),
    body
  )

  controller = world.createCharacterController(0.02)
  controller.enableAutostep(0.5, 0.25, true)
  controller.enableSnapToGround(0.45)
  controller.setMaxSlopeClimbAngle((52 * Math.PI) / 180)
  controller.setMinSlopeSlideAngle((34 * Math.PI) / 180)
  controller.setApplyImpulsesToDynamicBodies(true)
  controller.setCharacterMass(80)

  scope.postMessage({
    type: 'ready',
    buildMs: performance.now() - t0,
    colliderCount,
    spawn: { ...spawn },
    terrainBuildMs,
    terrainBackend: source.backend
  })
}

function step(seq: number, dt: number, dx: number, dy: number, dz: number, flying = false): void {
  if (!world || !body || !collider || !controller) return
  const t0 = performance.now()

  // Standing on something: suppress the downward component the sim keeps
  // generating from gravity, which would otherwise translate the capsule a few
  // millimetres per step and read as a slow sink into the ground.
  //
  // Not while flying: holding descend near the ground produced no descent at
  // all, because this zeroed the only downward input the player had.
  const pushDown = !flying && lastGrounded && dy < 0 ? 0 : dy

  // Snap-to-ground pulls the capsule down whenever the ground is within 0.45 m.
  // In flight that is a constant downward force the player never asked for, and
  // it made climbing away from the ground take seconds instead of a moment.
  controller.enableSnapToGround(flying ? 0 : 0.45)

  world.timestep = dt
  controller.computeColliderMovement(collider, { x: dx, y: pushDown, z: dz })
  const mv = controller.computedMovement()
  const t = body.translation()
  body.setNextKinematicTranslation({ x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z })
  world.step()

  const p = body.translation()
  ensureTerrain(p.x, p.z)
  updateActivation(p.x, p.z)

  if (p.y < -400) {
    body.setTranslation({ x: spawn.x, y: spawn.y, z: spawn.z }, true)
    body.setNextKinematicTranslation({ x: spawn.x, y: spawn.y, z: spawn.z })
  }

  lastGrounded = controller.computedGrounded()

  scope.postMessage({
    type: 'state',
    seq,
    x: body.translation().x,
    y: body.translation().y,
    z: body.translation().z,
    grounded: lastGrounded,
    stepMs: performance.now() - t0,
    terrainBuilds,
    activeBodies,
    sleepingBodies
  })
}

/** Translate the whole world. Used by the floating-origin rebase. */
function rebase(dx: number, dz: number, seq: number): void {
  if (!world || !body) return
  const t = body.translation()
  body.setTranslation({ x: t.x - dx, y: t.y, z: t.z - dz }, true)
  body.setNextKinematicTranslation({ x: t.x - dx, y: t.y, z: t.z - dz })
  spawn = { x: spawn.x - dx, y: spawn.y, z: spawn.z - dz }

  if (terrainBody) {
    terrainBody.setTranslation(
      { x: terrainCentre.x - dx, y: 0, z: terrainCentre.z - dz },
      true
    )
    terrainCentre = { x: terrainCentre.x - dx, z: terrainCentre.z - dz }
  }
  for (const rb of propBodies) {
    const p = rb.translation()
    rb.setTranslation({ x: p.x - dx, y: p.y, z: p.z - dz }, true)
  }
  for (const prop of dynamicProps) {
    const p = prop.body.translation()
    prop.body.setTranslation({ x: p.x - dx, y: p.y, z: p.z - dz }, true)
  }

  scope.postMessage({
    type: 'state',
    seq,
    x: body.translation().x,
    y: body.translation().y,
    z: body.translation().z,
    grounded: lastGrounded,
    stepMs: 0,
    terrainBuilds,
    activeBodies,
    sleepingBodies
  })
}

scope.onmessage = (event: MessageEvent<ToWorker>): void => {
  const msg = event.data
  try {
    switch (msg.type) {
      case 'init':
        void init(msg.seed, msg.gravity, msg.baseUrl, msg.spawn).catch((err: unknown) => {
          scope.postMessage({ type: 'error', message: String(err) })
        })
        break
      case 'step':
        step(msg.seq, msg.dt, msg.dx, msg.dy, msg.dz, msg.flying === true)
        break
      case 'reset': {
        lastGrounded = false
        if (body) {
          const y = groundY(spawn.x, spawn.z) + 2.5
          body.setTranslation({ x: spawn.x, y, z: spawn.z }, true)
          body.setNextKinematicTranslation({ x: spawn.x, y, z: spawn.z })
          scope.postMessage({
            type: 'state',
            seq: msg.seq,
            x: spawn.x,
            y,
            z: spawn.z,
            grounded: false,
            stepMs: 0,
            terrainBuilds,
            activeBodies,
            sleepingBodies
          })
        }
        break
      }
      case 'impulse': {
        // Applied to every dynamic body inside the radius, falling off linearly.
        // This is the whole of "powers interact with the world": the visual is
        // decoration, this is the part the player can feel.
        let affected = 0
        for (const prop of dynamicProps) {
          const t = prop.body.translation()
          const dx = t.x - msg.x
          const dy = t.y - msg.y
          const dz = t.z - msg.z
          const d = Math.hypot(dx, dy, dz)
          if (d > msg.radius || d < 1e-4) continue
          const falloff = 1 - d / msg.radius
          const scale = (msg.strength * falloff) / d
          prop.body.wakeUp()
          prop.awake = true
          prop.body.applyImpulse(
            {
              x: dx * scale,
              y: (dy * scale) + msg.strength * falloff * msg.up,
              z: dz * scale
            },
            true
          )
          affected++
        }
        scope.postMessage({ type: 'impulse-result', affected, bodies: dynamicProps.length })
        break
      }
      case 'rebase':
        rebase(msg.dx, msg.dz, msg.seq)
        break
      case 'teleport': {
        if (!body) break
        lastGrounded = false
        const y = msg.y ?? groundY(msg.x, msg.z) + 3
        body.setTranslation({ x: msg.x, y, z: msg.z }, true)
        body.setNextKinematicTranslation({ x: msg.x, y, z: msg.z })
        ensureTerrain(msg.x, msg.z)
        updateActivation(msg.x, msg.z)
        scope.postMessage({
          type: 'state',
          seq: msg.seq,
          x: msg.x,
          y,
          z: msg.z,
          grounded: false,
          stepMs: 0,
          terrainBuilds,
          activeBodies,
          sleepingBodies
        })
        break
      }
    }
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}

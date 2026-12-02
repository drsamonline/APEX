/**
 * Physics worker — owns collision resolution, never owns time.
 *
 * The page sends exactly one `step` per fixed tick at 1/60 s and the worker
 * answers with the resolved transform. There is no `setInterval`, no internal
 * accumulator, and no rendering here: the one-clock rule from the Blueprint.
 *
 * Rapier's kinematic character controller resolves the capsule against the
 * static world (slide, step-up, slope limit, snap-to-ground). The sim core
 * decides *where the player wants to be*; this worker decides *where they can
 * actually be*.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import { generateLayout } from '../world/layout'
import { CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS } from './constants'
import type { FromWorker, ToWorker } from './protocol'

interface WorkerScope {
  postMessage(message: FromWorker): void
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null
}

const scope = self as unknown as WorkerScope


let world: RAPIER.World | null = null
let body: RAPIER.RigidBody | null = null
let collider: RAPIER.Collider | null = null
let controller: RAPIER.KinematicCharacterController | null = null
let spawn = { x: 0, y: 3.2, z: 6 }
let colliderCount = 0
/** Ground contact from the previous step — see the note in `step()`. */
let lastGrounded = false

/** Yaw-then-tilt quaternion, written without pulling in a math library. */
function quat(yaw: number, tilt: number): { x: number; y: number; z: number; w: number } {
  const hy = yaw * 0.5
  const hx = tilt * 0.5
  const cy = Math.cos(hy)
  const sy = Math.sin(hy)
  const cx = Math.cos(hx)
  const sx = Math.sin(hx)
  // q = qYaw * qTilt
  return {
    x: cy * sx,
    y: sy * cx,
    z: -sy * sx,
    w: cy * cx
  }
}

async function init(seed: number, gravity: number, spawnPoint: { x: number; y: number; z: number }): Promise<void> {
  const t0 = performance.now()
  await RAPIER.init()
  spawn = spawnPoint

  world = new RAPIER.World({ x: 0, y: gravity, z: 0 })
  world.timestep = 1 / 60

  // Ground slab.
  const groundBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -1, 0)
  )
  world.createCollider(RAPIER.ColliderDesc.cuboid(600, 1, 600), groundBody)

  // Deterministic props — the same layout the renderer draws.
  colliderCount = 1
  for (const o of generateLayout(seed)) {
    const rb = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(o.x, o.y, o.z)
        .setRotation(quat(o.yaw, o.tilt))
    )
    world.createCollider(RAPIER.ColliderDesc.cuboid(o.hx, o.hy, o.hz), rb)
    colliderCount++
  }

  body = world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y, spawn.z)
  )
  collider = world.createCollider(
    RAPIER.ColliderDesc.capsule(CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS),
    body
  )

  controller = world.createCharacterController(0.02)
  controller.enableAutostep(0.45, 0.2, true)
  controller.enableSnapToGround(0.4)
  controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180)
  controller.setMinSlopeSlideAngle((32 * Math.PI) / 180)
  controller.setApplyImpulsesToDynamicBodies(true)
  controller.setCharacterMass(80)

  scope.postMessage({
    type: 'ready',
    buildMs: performance.now() - t0,
    colliderCount
  })
}

function step(seq: number, dt: number, dx: number, dy: number, dz: number): void {
  if (!world || !body || !collider || !controller) return
  const t0 = performance.now()

  // Standing on something: suppress the downward component the sim keeps
  // generating from gravity. The controller will happily translate the capsule
  // by it a few millimetres per step, which reads as the character slowly
  // sinking into the floor. Snap-to-ground already handles walking downhill, so
  // dropping the component here costs nothing and stops the creep.
  const pushDown = lastGrounded && dy < 0 ? 0 : dy

  world.timestep = dt
  controller.computeColliderMovement(collider, { x: dx, y: pushDown, z: dz })
  const mv = controller.computedMovement()
  const t = body.translation()
  body.setNextKinematicTranslation({ x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z })
  world.step()

  const p = body.translation()
  // Fell out of the world: put the capsule back rather than lose it.
  if (p.y < -40) {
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
    stepMs: performance.now() - t0
  })
}

scope.onmessage = (event: MessageEvent<ToWorker>): void => {
  const msg = event.data
  try {
    switch (msg.type) {
      case 'init':
        void init(msg.seed, msg.gravity, msg.spawn).catch((err: unknown) => {
          scope.postMessage({ type: 'error', message: String(err) })
        })
        break
      case 'step':
        step(msg.seq, msg.dt, msg.dx, msg.dy, msg.dz)
        break
      case 'reset':
        lastGrounded = false
        if (body) {
          body.setTranslation({ x: spawn.x, y: spawn.y, z: spawn.z }, true)
          body.setNextKinematicTranslation({ x: spawn.x, y: spawn.y, z: spawn.z })
        }
        scope.postMessage({
          type: 'state',
          seq: msg.seq,
          x: spawn.x,
          y: spawn.y,
          z: spawn.z,
          grounded: false,
          stepMs: 0
        })
        break
    }
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}

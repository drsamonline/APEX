import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/**
 * The player character.
 *
 * Built entirely from primitives at boot — no model, no texture, no download —
 * the same discipline as the terrain. The palette is sampled from a photograph
 * of the project's author: warm skin (#c69a7e), dark hair (#4a3b33), a charcoal
 * jacket (#6d6870) and darker trousers (#45444a). It is a stylised figure in
 * those colours, not a portrait, and it is not trying to be one.
 *
 * Five draw calls: one merged body, two arms, two legs. The body is merged with
 * vertex colours because nothing in it moves independently.
 */

export interface CharacterPalette {
  skin: number
  hair: number
  jacket: number
  trousers: number
  boot: number
  accent: number
}

/** Sampled from the support portrait in the author's other repositories. */
export const PORTRAIT_PALETTE: CharacterPalette = {
  skin: 0xc69a7e,
  hair: 0x4a3b33,
  jacket: 0x6d6870,
  trousers: 0x45444a,
  boot: 0x24242a,
  accent: 0x57e0c8
}

export interface CharacterState {
  /** Horizontal speed in metres per second. */
  speed: number
  flying: boolean
  grounded: boolean
  /** Vertical velocity, for the airborne pose. */
  vertical: number
}

export type AnimState = 'idle' | 'walk' | 'run' | 'sprint' | 'air' | 'fly' | 'land'

export interface Character {
  group: THREE.Group
  update(dt: number, state: CharacterState): void
  /** The state the machine settled on this frame, for the HUD and for tests. */
  readonly state: AnimState
  /** Blend weight per state, 0..1, always summing to 1. */
  readonly weights: Readonly<Record<AnimState, number>>
  dispose(): void
}

const TOTAL_HEIGHT = 2.0
const FOOT_Y = -1.0
const HIP_Y = -0.18
const SHOULDER_Y = 0.52

export function createCharacter(palette: CharacterPalette = PORTRAIT_PALETTE): Character {
  // Two groups: the root carries the physics transform (position, facing), the
  // inner one carries the animation (bob, lean). Animating the root would fight
  // the physics worker for the player's Y every frame.
  const group = new THREE.Group()
  group.name = 'player'
  const inner = new THREE.Group()
  inner.name = 'character'
  group.add(inner)

  const bodyMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.62,
    metalness: 0.06
  })
  const limbMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.68,
    metalness: 0.04
  })

  // --- body: torso, shoulders, neck, head, hair, visor, belt --------------
  const bodyParts: THREE.BufferGeometry[] = [
    paint(new THREE.BoxGeometry(0.44, 0.72, 0.24), palette.jacket).translate(0, 0.16, 0),
    paint(new THREE.BoxGeometry(0.56, 0.16, 0.26), palette.jacket).translate(0, 0.5, 0),
    paint(new THREE.BoxGeometry(0.46, 0.07, 0.25), palette.trousers).translate(0, -0.21, 0),
    paint(new THREE.CylinderGeometry(0.07, 0.08, 0.1, 8), palette.skin).translate(0, 0.62, 0),
    paint(new THREE.SphereGeometry(0.17, 14, 12), palette.skin).scale(1, 1.08, 0.95).translate(0, 0.79, 0),
    // hair: a cap sitting over the crown and back of the head
    // A cap over the crown only. At 0.58 * PI it came down over the brow and
    // covered the face, which is why the head read as a solid ball.
    paint(new THREE.SphereGeometry(0.178, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), palette.hair)
      .scale(1, 1.05, 1)
      .translate(0, 0.805, -0.006),
    // The front. Everything below sits on -Z because the camera is at +Z: from
    // behind you see a plain head and a plain back, from the front you see eyes.
    // Without this the figure looked identical from every side, which is why it
    // read as facing the camera no matter where it pointed.
    paint(new THREE.BoxGeometry(0.2, 0.045, 0.03), palette.accent).translate(0, 0.79, -0.155),
    // Eyes sit just proud of the head surface. At z = -0.163 they were level
    // with it and the depth buffer swallowed them.
    paint(new THREE.BoxGeometry(0.05, 0.042, 0.03), 0x14181c).translate(-0.058, 0.82, -0.172),
    paint(new THREE.BoxGeometry(0.05, 0.042, 0.03), 0x14181c).translate(0.058, 0.82, -0.172),
    // a hair mass at the back of the skull, so the head is not a smooth ball
    paint(new THREE.SphereGeometry(0.15, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), palette.hair)
      .scale(1, 1, 0.72)
      .translate(0, 0.8, 0.055),
    // jacket front, only on -Z
    paint(new THREE.BoxGeometry(0.3, 0.5, 0.02), palette.accent).translate(0, 0.18, -0.125)
  ]
  const body = new THREE.Mesh(mergeAll(bodyParts), bodyMaterial)
  body.name = 'character-body'
  body.castShadow = true
  body.receiveShadow = true
  inner.add(body)

  // --- limbs, each pivoted at its joint so a rotation swings it ----------
  const armParts = (): THREE.BufferGeometry[] => [
    paint(new THREE.BoxGeometry(0.11, 0.34, 0.11), palette.jacket).translate(0, -0.17, 0),
    paint(new THREE.BoxGeometry(0.1, 0.3, 0.1), palette.skin).translate(0, -0.48, 0),
    paint(new THREE.BoxGeometry(0.11, 0.1, 0.12), palette.skin).translate(0, -0.66, 0)
  ]
  const legParts = (): THREE.BufferGeometry[] => [
    paint(new THREE.BoxGeometry(0.145, 0.36, 0.145), palette.trousers).translate(0, -0.18, 0),
    paint(new THREE.BoxGeometry(0.13, 0.34, 0.13), palette.trousers).translate(0, -0.52, 0),
    paint(new THREE.BoxGeometry(0.15, 0.1, 0.24), palette.boot).translate(0, -0.74, 0.04)
  ]

  const armL = new THREE.Mesh(mergeAll(armParts()), limbMaterial)
  armL.position.set(-0.33, SHOULDER_Y, 0)
  const armR = new THREE.Mesh(mergeAll(armParts()), limbMaterial)
  armR.position.set(0.33, SHOULDER_Y, 0)
  armR.scale.x = -1

  const legL = new THREE.Mesh(mergeAll(legParts()), limbMaterial)
  legL.position.set(-0.13, HIP_Y, 0)
  const legR = new THREE.Mesh(mergeAll(legParts()), limbMaterial)
  legR.position.set(0.13, HIP_Y, 0)

  for (const m of [armL, armR, legL, legR]) {
    m.name = 'character-limb'
    m.castShadow = true
    inner.add(m)
  }

  // --- animation state ----------------------------------------------------
  // A small state machine, not a pile of lerps. Each state owns a pose; the
  // machine cross-fades between them so a sprint out of a landing reads as one
  // movement instead of two poses fighting.
  let gait = 0
  let time = 0
  let lean = 0
  let flyBlend = 0
  let current: AnimState = 'idle'
  let landTimer = 0
  const blend: Record<AnimState, number> = {
    idle: 1,
    walk: 0,
    run: 0,
    sprint: 0,
    air: 0,
    fly: 0,
    land: 0
  }

  const pickState = (state: CharacterState): AnimState => {
    if (state.flying) return 'fly'
    if (!state.grounded) return landTimer > 0 ? 'land' : 'air'
    if (state.speed < 0.4) return 'idle'
    if (state.speed < 3.2) return 'walk'
    if (state.speed < 7.4) return 'run'
    return 'sprint'
  }

  const update = (dt: number, state: CharacterState): void => {
    time += dt
    if (landTimer > 0) landTimer = Math.max(0, landTimer - dt)

    const previous = current
    current = pickState(state)
    if (current === 'land' && previous !== 'land') landTimer = 0.16

    // Cross-fade: the new state rises at 12/s, everything else decays at 10/s.
    const rise = Math.min(1, dt * 12)
    for (const key of Object.keys(blend) as AnimState[]) {
      const target = key === current ? 1 : 0
      blend[key] += (target - blend[key]) * rise
    }
    const total = (Object.values(blend) as number[]).reduce((a, b) => a + b, 0) || 1
    for (const key of Object.keys(blend) as AnimState[]) blend[key] /= total

    const runBlend = Math.min(1, state.speed / 6.5)
    flyBlend += ((state.flying ? 1 : 0) - flyBlend) * Math.min(1, dt * 6)
    const airborne = state.grounded ? 0 : Math.min(1, Math.abs(state.vertical) / 6)

    // Stride length follows speed, so the feet do not skate at low speed.
    gait += dt * (2.6 + state.speed * 1.15) * (runBlend > 0.02 ? 1 : 0)

    const swing = Math.sin(gait) * (0.35 + runBlend * 0.55)
    const counter = Math.sin(gait + Math.PI) * (0.28 + runBlend * 0.5)

    const idleBob = Math.sin(time * 1.7) * 0.012
    const runBob = Math.abs(Math.sin(gait)) * 0.045 * runBlend

    inner.position.y = idleBob + runBob

    // Legs: stride on the ground, tucked in flight, trailing when falling.
    legL.rotation.x = swing * (1 - flyBlend) + flyBlend * -0.32 + airborne * 0.18
    legR.rotation.x = counter * (1 - flyBlend) + flyBlend * -0.18 + airborne * 0.1

    // Arms: counter-swing while running, swept back in flight. A hanging limb
    // rotated positively about X swings towards -Z, which is the direction the
    // figure faces — so a swept-back flight pose is negative.
    armL.rotation.x = counter * 0.9 * (1 - flyBlend) + flyBlend * -0.85
    armR.rotation.x = swing * 0.9 * (1 - flyBlend) + flyBlend * -0.85
    armL.rotation.z = flyBlend * 0.25 + 0.06
    armR.rotation.z = -flyBlend * 0.25 - 0.06

    // Lean into speed, and pitch forward in flight. A positive rotation about X
    // tips the top of the body towards +Z, which is backwards for a figure
    // facing -Z — so the lean is applied negative.
    const targetLean = runBlend * 0.12 + flyBlend * (0.25 + Math.min(0.35, state.speed / 60))
    lean += (targetLean - lean) * Math.min(1, dt * 5)
    inner.rotation.x = -lean
  }

  const weights = blend as Readonly<Record<AnimState, number>>

  const dispose = (): void => {
    body.geometry.dispose()
    bodyMaterial.dispose()
    limbMaterial.dispose()
    for (const m of [armL, armR, legL, legR]) m.geometry.dispose()
  }

  return {
    group,
    update,
    get state() {
      return current
    },
    get weights() {
      return weights
    },
    dispose
  }
}

/** Give a geometry a flat vertex colour and drop uv, so everything can merge. */
function paint(geometry: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const colour = new THREE.Color(hex)
  const count = geometry.getAttribute('position').count
  const colours = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    colours[i * 3] = colour.r
    colours[i * 3 + 1] = colour.g
    colours[i * 3 + 2] = colour.b
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  geometry.deleteAttribute('uv')
  return geometry
}

function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false)
  for (const p of parts) p.dispose()
  if (!merged) throw new Error('APEX: character geometry failed to merge')
  merged.computeBoundingSphere()
  return merged
}

export const CHARACTER_HEIGHT = TOTAL_HEIGHT
export const CHARACTER_FOOT_OFFSET = FOOT_Y

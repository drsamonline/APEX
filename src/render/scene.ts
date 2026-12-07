import * as THREE from 'three'
import { generateLayout, type Obstacle } from '../world/layout'
import { CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS } from '../physics/constants'
import { createCharacter, type Character } from './character'

/**
 * The Batch 1 scene: sky dome, procedural ground, the deterministic obstacle
 * layout, and the player capsule. Draw-call budget is protected from the start —
 * all 44 obstacles are one InstancedMesh, not 44 meshes.
 */

export interface SceneBundle {
  scene: THREE.Scene
  player: THREE.Group
  character: Character
  obstacles: THREE.InstancedMesh
  drawCallBudget: number
  /** The one shadow-casting light, so the shadow camera can follow the player. */
  sun: THREE.DirectionalLight
}

export async function buildScene(
  _nodeBased: boolean,
  drawCallBudget: number,
  groundY: (x: number, z: number) => number,
  spawn: { x: number; z: number },
  shadowRadius = 0
): Promise<SceneBundle> {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x1b3244)
  scene.fog = new THREE.Fog(0x1b3244, 140, 560)

  scene.add(buildSkyDome())
  const sun = addLights(scene, shadowRadius)

  const obstacles = buildObstacles(groundY, spawn)
  scene.add(obstacles)

  const character = createCharacter()
  const player = character.group
  player.position.set(spawn.x, 0, spawn.z)
  scene.add(player)

  const blob = buildContactShadow()
  player.add(blob)

  return { scene, player, character, obstacles, drawCallBudget, sun }
}

/** The dome's horizon colour. The fog has to match it or the horizon shows a
 *  seam where the fogged terrain meets the sky. */
export const SKY_HORIZON = 0x6f9fbb

function buildSkyDome(): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(900, 24, 12)
  const position = geometry.getAttribute('position')
  const colors = new Float32Array(position.count * 3)
  // Bright enough that a day tint reads as sky rather than as night: the
  // day/night cycle multiplies this, it does not replace it.
  const horizon = new THREE.Color(SKY_HORIZON)
  const zenith = new THREE.Color(0x1b3450)
  const c = new THREE.Color()

  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i) / 900
    const t = Math.max(0, Math.min(1, (y + 0.15) / 1.05))
    c.copy(horizon).lerp(zenith, Math.pow(t, 0.65))
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))

  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false
  })
  const dome = new THREE.Mesh(geometry, material)
  dome.name = 'sky'
  dome.renderOrder = -1
  return dome
}

function addLights(scene: THREE.Scene, shadowRadius: number): THREE.DirectionalLight {
    // Sky above, ground bounce below. The ground colour is warm because the
  // terrain is; a cold bounce makes every downward-facing surface read as dead.
  const hemi = new THREE.HemisphereLight(0x8ab4dc, 0x3b2f22, 1.0)
  scene.add(hemi)

  const key = new THREE.DirectionalLight(0xffe6c4, 2.0)
  key.position.set(70, 110, 45)
  scene.add(key)

  if (shadowRadius > 0) {
    // One shadow, cast by the sun, with a frustum tight around the player. A
    // wide frustum at this map size is mush; a narrow one is legible.
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    key.shadow.camera.left = -shadowRadius
    key.shadow.camera.right = shadowRadius
    key.shadow.camera.top = shadowRadius
    key.shadow.camera.bottom = -shadowRadius
    key.shadow.camera.near = 1
    key.shadow.camera.far = 420
    key.shadow.bias = -0.0008
    key.shadow.normalBias = 0.6
  }

  const rim = new THREE.DirectionalLight(0x2fd0c0, 0.3)
  rim.position.set(-60, 30, -80)
  scene.add(rim)

  return key
}

/** Plinth, shaft, capital — one geometry, still one draw call for all of them. */
function columnGeometry(): THREE.BufferGeometry {
  const parts = [
    new THREE.BoxGeometry(2.2, 0.3, 2.2).translate(0, -0.85, 0),
    new THREE.BoxGeometry(1.3, 1.4, 1.3).translate(0, 0, 0),
    new THREE.BoxGeometry(2, 0.26, 2).translate(0, 0.83, 0)
  ]
  for (const part of parts) part.deleteAttribute('uv')
  const merged = mergeSimple(parts)
  for (const part of parts) part.dispose()
  merged.computeBoundingSphere()
  return merged
}

function mergeSimple(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const indices: number[] = []
  let offset = 0
  for (const part of parts) {
    const pos = part.getAttribute('position')
    const nor = part.getAttribute('normal')
    const idx = part.getIndex()
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i))
      normals.push(nor.getX(i), nor.getY(i), nor.getZ(i))
    }
    if (idx) for (let i = 0; i < idx.count; i++) indices.push(idx.getX(i) + offset)
    offset += pos.count
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  g.setIndex(indices)
  return g
}

function buildObstacles(
  groundY: (x: number, z: number) => number,
  spawn: { x: number; z: number }
): THREE.InstancedMesh {
  const layout: Obstacle[] = generateLayout(0xa9e7, groundY, spawn)
  // A column, not a box. The ring of 1.8 x 6 m slabs read as random grey walls
  // standing in a field, which is what "clipping errors" looked like from the
  // ground. A plinth, a shaft and a capital make the same 44 instances read as
  // a ruin, which is what the first mission asks the player to walk into.
  const geometry = columnGeometry()
  // White base: the per-instance colour below *multiplies* this, so a tinted
  // base would darken every instance twice.
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.1
  })
  const mesh = new THREE.InstancedMesh(geometry, material, layout.length)
  mesh.name = 'obstacles'

  const matrix = new THREE.Matrix4()
  const quaternion = new THREE.Quaternion()
  const euler = new THREE.Euler()
  const position = new THREE.Vector3()
  const scale = new THREE.Vector3()
  const color = new THREE.Color()

  for (let i = 0; i < layout.length; i++) {
    const o = layout[i]
    euler.set(o.tilt, o.yaw, 0, 'YXZ')
    quaternion.setFromEuler(euler)
    position.set(o.x, o.y, o.z)
    scale.set(o.hx, o.hy, o.hz)
    matrix.compose(position, quaternion, scale)
    mesh.setMatrixAt(i, matrix)

    const shade = o.kind === 'ramp' ? 0x46b3a6 : o.kind === 'pillar' ? 0x6f93a8 : 0x4a6478
    color.setHex(shade)
    mesh.setColorAt(i, color)
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  mesh.frustumCulled = true
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

/** Cheap contact shadow: a canvas radial gradient, no shadow map in Batch 1. */
function buildContactShadow(): THREE.Mesh {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    gradient.addColorStop(0, 'rgba(0,0,0,0.55)')
    gradient.addColorStop(0.55, 'rgba(0,0,0,0.22)')
    gradient.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, size, size)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 2.4),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, fog: false })
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = -(CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS) + 0.03
  mesh.name = 'contact-shadow'
  return mesh
}

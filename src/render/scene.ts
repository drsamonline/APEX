import * as THREE from 'three'
import { generateLayout, SPAWN, type Obstacle } from '../world/layout'
import { CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS } from '../physics/constants'
import { createGroundMaterial } from './materials'

/**
 * The Batch 1 scene: sky dome, procedural ground, the deterministic obstacle
 * layout, and the player capsule. Draw-call budget is protected from the start —
 * all 44 obstacles are one InstancedMesh, not 44 meshes.
 */

export interface SceneBundle {
  scene: THREE.Scene
  player: THREE.Group
  obstacles: THREE.InstancedMesh
  groundMaterialIsNode: boolean
  groundMaterialError?: string
  drawCallBudget: number
}

export async function buildScene(nodeBased: boolean, drawCallBudget: number): Promise<SceneBundle> {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x070d13)
  scene.fog = new THREE.Fog(0x0a141c, 70, 320)

  const ground = await createGroundMaterial(nodeBased)
  const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(1000, 1000, 1, 1), ground.material)
  groundMesh.rotation.x = -Math.PI / 2
  groundMesh.name = 'ground'
  scene.add(groundMesh)

  scene.add(buildSkyDome())
  addLights(scene)

  const obstacles = buildObstacles()
  scene.add(obstacles)

  const player = buildPlayer()
  player.position.set(SPAWN.x, SPAWN.y, SPAWN.z)
  scene.add(player)

  const blob = buildContactShadow()
  player.add(blob)

  return {
    scene,
    player,
    obstacles,
    groundMaterialIsNode: ground.nodeBased,
    groundMaterialError: ground.error,
    drawCallBudget
  }
}

function buildSkyDome(): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(900, 24, 12)
  const position = geometry.getAttribute('position')
  const colors = new Float32Array(position.count * 3)
  const horizon = new THREE.Color(0x1d3a4a)
  const zenith = new THREE.Color(0x05090f)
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

function addLights(scene: THREE.Scene): void {
  const hemi = new THREE.HemisphereLight(0x9dc4e0, 0x0a1014, 1.15)
  scene.add(hemi)

  const key = new THREE.DirectionalLight(0xffe6c4, 2.1)
  key.position.set(70, 110, 45)
  scene.add(key)

  const rim = new THREE.DirectionalLight(0x2fd0c0, 0.7)
  rim.position.set(-60, 30, -80)
  scene.add(rim)
}

function buildObstacles(): THREE.InstancedMesh {
  const layout: Obstacle[] = generateLayout()
  const geometry = new THREE.BoxGeometry(2, 2, 2)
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

    const shade = o.kind === 'ramp' ? 0x2f8f86 : o.kind === 'pillar' ? 0x4a6b80 : 0x2c4353
    color.setHex(shade)
    mesh.setColorAt(i, color)
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  mesh.frustumCulled = true
  return mesh
}

function buildPlayer(): THREE.Group {
  const group = new THREE.Group()
  group.name = 'player'

  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(CAPSULE_RADIUS, CAPSULE_HALF_HEIGHT * 2, 6, 14),
    new THREE.MeshStandardMaterial({
      color: 0x9fe8dc,
      roughness: 0.35,
      metalness: 0.45,
      emissive: 0x0d3b36,
      emissiveIntensity: 1
    })
  )
  body.name = 'capsule'
  group.add(body)

  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.14, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x0a2b2a, emissive: 0x2fe0c0, emissiveIntensity: 3 })
  )
  visor.position.set(0, 0.42, -0.34)
  visor.name = 'visor'
  group.add(visor)

  return group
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

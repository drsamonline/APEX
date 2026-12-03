import * as THREE from 'three'

/**
 * The objective beacon.
 *
 * A number in the corner of the HUD tells you how far; a column of light tells
 * you where. This is the difference between a game that explains itself and one
 * that asks you to read.
 *
 * Two draw calls: a beam whose alpha falls off with height, and a ring on the
 * ground that turns. Both are additive and depth-write-free, so the beam reads
 * through foliage without occluding anything.
 */

export interface Marker {
  group: THREE.Group
  /** World position, or null to hide. */
  setTarget(x: number | null, z: number | null, groundY: number): void
  update(dt: number, player: { x: number; z: number }): void
  readonly visible: boolean
}

const BEAM_HEIGHT = 46
const BEAM_RADIUS = 0.55

export async function createMarker(nodeBased: boolean): Promise<Marker> {
  const group = new THREE.Group()
  group.name = 'objective-marker'
  group.visible = false

  let beamMaterial: THREE.Material
  try {
    if (!nodeBased) throw new Error('node renderer not active')
    beamMaterial = await buildBeamMaterial()
  } catch (err) {
    console.warn('[apex] TSL marker unavailable, using a plain material.', err)
    beamMaterial = new THREE.MeshBasicMaterial({
      color: 0x57e0c8,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    })
  }

  const beamGeometry = new THREE.CylinderGeometry(BEAM_RADIUS * 0.35, BEAM_RADIUS, BEAM_HEIGHT, 10, 1, true)
  const beam = new THREE.Mesh(beamGeometry, beamMaterial)
  beam.position.y = BEAM_HEIGHT / 2
  beam.name = 'marker-beam'
  beam.frustumCulled = false

  const ringGeometry = new THREE.TorusGeometry(2.4, 0.08, 6, 32)
  ringGeometry.rotateX(Math.PI / 2)
  const ringMaterial = new THREE.MeshBasicMaterial({
    color: 0x57e0c8,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  })
  const ring = new THREE.Mesh(ringGeometry, ringMaterial)
  ring.name = 'marker-ring'
  ring.position.y = 0.35

  group.add(beam, ring)

  let clock = 0
  let target: { x: number; z: number } | null = null

  return {
    group,
    get visible() {
      return group.visible
    },
    setTarget(x, z, groundY) {
      if (x === null || z === null) {
        group.visible = false
        target = null
        return
      }
      group.visible = true
      target = { x, z }
      group.position.set(x, groundY, z)
    },
    update(dt, player) {
      if (!group.visible || !target) return
      clock += dt
      ring.rotation.y = clock * 0.6
      // Fade the beacon out when the player is standing in it, so it does not
      // wash the screen at exactly the moment they arrive.
      const distance = Math.hypot(player.x - target.x, player.z - target.z)
      const near = Math.min(1, Math.max(0, (distance - 3) / 10))
      const material = beam.material as THREE.Material & { opacity: number }
      if ('opacity' in material) material.opacity = 0.25 + near * 0.55
      ring.scale.setScalar(0.85 + Math.sin(clock * 2) * 0.06)
    }
  }
}

/** Beam that fades with height: bright at the base, gone at the top. */
async function buildBeamMaterial(): Promise<THREE.Material> {
  const { MeshBasicNodeMaterial } = await import('three/webgpu')
  const tsl = await import('three/tsl')
  const T = tsl as unknown as Record<string, any>

  const material = new MeshBasicNodeMaterial()
  material.transparent = true
  material.depthWrite = false
  material.side = THREE.DoubleSide
  material.blending = THREE.AdditiveBlending

  // A THREE cylinder is centred on its own origin: local Y runs
  // -BEAM_HEIGHT/2 .. +BEAM_HEIGHT/2, not 0..BEAM_HEIGHT. Dividing that range
  // straight through gave -0.5..0.5, so smoothstep never reached 1 and the beam
  // was still half-bright at the top — a solid white column instead of a fade.
  const y = T.positionGeometry.y.add(BEAM_HEIGHT * 0.5)
  const fade = T.float(1).sub(T.smoothstep(0.0, 1.0, y.div(BEAM_HEIGHT)))
  const colour = T.vec3(0.34, 0.88, 0.78)

  // Additive on a bright sky saturates to white; holding the alpha back is
  // what keeps the beam reading as teal rather than as a white column.
  material.colorNode = T.vec4(colour.mul(fade), fade.mul(0.55))
  return material as unknown as THREE.Material
}

import * as THREE from 'three'

/**
 * Sea level.
 *
 * A flat plane, not an FFT ocean. The Blueprint's `poseidon` and `Ultra-Water`
 * are both worth having, but they are a Batch 5 stretch: what the world needs
 * first is water that exists, sits at sea level, moves, and costs nothing. A
 * two-triangle plane with an animated TSL surface does that in one draw call
 * and one millisecond, which is the gate this phase is measured against.
 *
 * The plane follows the player, snapped to a grid, so it reads as infinite
 * without an infinite mesh.
 */

export const SEA_LEVEL = 0.15

export interface Water {
  mesh: THREE.Mesh
  update(dt: number, player: { x: number; z: number }): void
  dispose(): void
}

export async function createWater(nodeBased: boolean, size = 6000): Promise<Water> {
  const geometry = new THREE.PlaneGeometry(size, size, 1, 1)
  geometry.rotateX(-Math.PI / 2)

  let material: THREE.Material
  let timeNode: { value: number } | null = null
  try {
    if (!nodeBased) throw new Error('node renderer not active')
    const built = await buildTslWater()
    material = built.material
    timeNode = built.timeNode
  } catch (err) {
    console.warn('[apex] TSL water unavailable, using a flat material.', err)
    material = new THREE.MeshStandardMaterial({
      color: 0x123a4a,
      roughness: 0.18,
      metalness: 0.35,
      transparent: true,
      opacity: 0.88
    })
  }

  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = 'water'
  mesh.position.y = SEA_LEVEL
  mesh.renderOrder = 1

  let clock = 0
  const update = (dt: number, player: { x: number; z: number }): void => {
    clock += dt
    if (timeNode) timeNode.value = clock
    // Snap to 100 m so the surface does not visibly slide under the player.
    mesh.position.x = Math.round(player.x / 100) * 100
    mesh.position.z = Math.round(player.z / 100) * 100
  }

  return {
    mesh,
    update,
    dispose: () => {
      geometry.dispose()
      material.dispose()
    }
  }
}

async function buildTslWater(): Promise<{ material: THREE.Material; timeNode: { value: number } }> {
  const { MeshStandardNodeMaterial } = await import('three/webgpu')
  const tsl = await import('three/tsl')
  const T = tsl as unknown as Record<string, any>

  const material = new MeshStandardNodeMaterial()
  material.transparent = true
  material.roughness = 0.14
  material.metalness = 0.42

  const uTime = T.uniform(0)
  const p = T.positionWorld

  // Three crossed sine trains: cheap, stable, and enough to break the mirror.
  const wave =
    T.sin(p.x.mul(0.09).add(uTime.mul(0.9))).mul(0.5).add(
      T.sin(p.z.mul(0.13).sub(uTime.mul(0.7))).mul(0.5)
    ).add(
      T.sin(p.x.mul(0.31).add(p.z.mul(0.27)).add(uTime.mul(1.6))).mul(0.25)
    )

  const ripple = wave.mul(0.5).add(0.5)
  const deep = T.vec3(0.02, 0.09, 0.14)
  const shallow = T.vec3(0.07, 0.24, 0.3)

  material.colorNode = T.mix(deep, shallow, ripple)
  material.emissiveNode = T.vec3(0.02, 0.08, 0.1).mul(ripple)
  material.roughnessNode = T.mix(T.float(0.06), T.float(0.3), ripple)

  return { material: material as unknown as THREE.Material, timeNode: uTime }
}

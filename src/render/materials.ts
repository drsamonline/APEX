import * as THREE from 'three'

/**
 * The ground material — authored in TSL so it compiles to WGSL *and* GLSL from
 * one source (Blueprint core rule 1: never write raw WGSL or GLSL).
 *
 * Everything here is procedural: no textures to download, and the grid is a
 * world-space function so it stays crisp at any camera distance.
 */

export interface GroundMaterialResult {
  material: THREE.Material
  /** True when the TSL path was used. */
  nodeBased: boolean
  error?: string
}

export async function createGroundMaterial(nodeBased: boolean): Promise<GroundMaterialResult> {
  if (nodeBased) {
    try {
      return { material: await buildTslGround(), nodeBased: true }
    } catch (err) {
      console.warn('[apex] TSL ground material failed, using standard material.', err)
      return {
        material: buildFallbackGround(),
        nodeBased: false,
        error: err instanceof Error ? err.message : String(err)
      }
    }
  }
  return { material: buildFallbackGround(), nodeBased: false }
}

async function buildTslGround(): Promise<THREE.Material> {
  const { MeshStandardNodeMaterial } = await import('three/webgpu')
  const tsl = await import('three/tsl')

  // Typed loosely on purpose: the TSL surface moves between three releases and
  // a type-level break must not stop the game from booting.
  const T = tsl as unknown as Record<string, any>

  const material = new MeshStandardNodeMaterial()
  material.roughness = 0.94
  material.metalness = 0.02

  const worldXZ = T.positionWorld.xz
  const cells = T.fract(worldXZ.mul(0.25))
  const centred = T.abs(cells.sub(0.5))
  const edge = T.min(centred.x, centred.y)
  const grid = T.float(1.0).sub(T.smoothstep(0.0, 0.018, edge))

  const dist = T.length(worldXZ)
  const fade = T.smoothstep(70.0, 230.0, dist)

  const base = T.vec3(0.026, 0.036, 0.05)
  const line = T.vec3(0.06, 0.46, 0.42)
  const strength = grid.mul(T.float(1.0).sub(fade))

  material.colorNode = T.mix(base, line, strength.mul(0.85))
  material.emissiveNode = line.mul(strength).mul(0.55)
  material.roughnessNode = T.mix(T.float(0.96), T.float(0.55), strength)

  return material as unknown as THREE.Material
}

function buildFallbackGround(): THREE.Material {
  return new THREE.MeshStandardMaterial({
    color: 0x0a1420,
    roughness: 0.95,
    metalness: 0.02
  })
}

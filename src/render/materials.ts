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

/**
 * Terrain material. Colour is a pure function of world height and surface
 * slope, so no vertex data has to carry it and the same source compiles to
 * WGSL and GLSL. Steep faces turn to rock at any altitude — that one rule does
 * most of the work of making mountains read as mountains.
 */
/**
 * Debug switch: render terrain unlit in its vertex colours. Lighting artefacts
 * vanish in this mode, which is how the seam-creep in Batch 2 was isolated to
 * normals rather than geometry. `?unlit` turns it on.
 */
let unlitTerrain = false

export function setUnlitTerrain(value: boolean): void {
  unlitTerrain = value
}

export async function createTerrainMaterial(nodeBased: boolean): Promise<GroundMaterialResult> {
  if (unlitTerrain) {
    return {
      material: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      nodeBased: false
    }
  }
  if (nodeBased) {
    try {
      return { material: await buildTslTerrain(), nodeBased: true }
    } catch (err) {
      console.warn('[apex] TSL terrain material failed, using vertex colours.', err)
      return {
        material: buildFallbackTerrain(),
        nodeBased: false,
        error: err instanceof Error ? err.message : String(err)
      }
    }
  }
  return { material: buildFallbackTerrain(), nodeBased: false }
}

async function buildTslTerrain(): Promise<THREE.Material> {
  const { MeshStandardNodeMaterial } = await import('three/webgpu')
  const tsl = await import('three/tsl')
  const T = tsl as unknown as Record<string, any>

  const material = new MeshStandardNodeMaterial()
  material.roughness = 0.95
  material.metalness = 0.0
  // The apron below every chunk edge must be visible from outside, whichever
  // way its winding ended up, or LOD seams read as holes in the world.
  material.side = THREE.DoubleSide

  const y = T.positionWorld.y
  const ny = T.normalWorld.y

  const sand = T.vec3(0.62, 0.56, 0.4)
  const grass = T.vec3(0.17, 0.28, 0.14)
  const forest = T.vec3(0.09, 0.18, 0.1)
  const rock = T.vec3(0.24, 0.21, 0.18)
  const snow = T.vec3(0.88, 0.91, 0.95)

  let colour = T.mix(sand, grass, T.smoothstep(2.0, 7.0, y))
  colour = T.mix(colour, forest, T.smoothstep(40.0, 72.0, y))
  colour = T.mix(colour, rock, T.smoothstep(84.0, 112.0, y))
  colour = T.mix(colour, snow, T.smoothstep(120.0, 140.0, y))

  // Flat-up normals are 1. Anything under ~0.6 is a cliff: rock.
  // Steep faces get rock. Written as 1 - smoothstep(0.5, 0.78) rather than
  // smoothstep(0.78, 0.5): reversed edges are undefined in GLSL and behave
  // differently between drivers.
  const steep = T.float(1).sub(T.smoothstep(0.5, 0.78, ny))
  colour = T.mix(colour, rock, steep)

  // A little large-scale variation so a hillside is not one flat colour.
  const patch = T.mix(T.float(0.86), T.float(1.14), T.fbm ? T.fbm(y) : T.float(1.0))
  material.colorNode = colour.mul(patch)

  return material as unknown as THREE.Material
}

function buildFallbackTerrain(): THREE.Material {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0.0,
    side: THREE.DoubleSide
  })
}

function buildFallbackGround(): THREE.Material {
  return new THREE.MeshStandardMaterial({
    color: 0x0a1420,
    roughness: 0.95,
    metalness: 0.02
  })
}

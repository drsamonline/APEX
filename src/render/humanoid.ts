import * as THREE from 'three'

/**
 * A humanoid built from boxes, merged into one geometry.
 *
 * Proportions follow the 12-bone rig in the author's `eldervale` repository
 * (`game/src/core/AssetManager.ts`, `humanoidBones`): hips at 0.92 m, chest at
 * 1.38 m, head at 1.64 m, a 0.46 m chest and 0.11 m arms. The earlier figures
 * here were a torso box, two leg boxes and a sphere — no arms, no face, nothing
 * that reads as a person at ten metres, which is why they looked wrong.
 *
 * The figure faces -Z, matching the camera convention in `docs/DECISIONS.md`
 * D15: the camera sits at +Z, so the face, the chest accent and the toes all
 * point at -Z and the back of the head is plain.
 *
 * One geometry, one draw call, vertex colours so a single instanced mesh can
 * carry several materials' worth of detail.
 */

export interface HumanoidPalette {
  skin: number
  hair: number
  cloth: number
  accent: number
  boot: number
}

export const DEFAULT_HUMANOID: HumanoidPalette = {
  skin: 0xc69a7e,
  hair: 0x3b3029,
  cloth: 0x4a5568,
  accent: 0x57e0c8,
  boot: 0x2b2f36
}

const box = (
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  colour: number
): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(w, h, d)
  g.deleteAttribute('uv')
  g.translate(x, y, z)
  const c = new THREE.Color(colour)
  const count = g.getAttribute('position').count
  const colours = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    colours[i * 3] = c.r
    colours[i * 3 + 1] = c.g
    colours[i * 3 + 2] = c.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  return g
}

/**
 * Build the merged figure. `scale` stretches the whole thing, `bulk` widens the
 * torso and arms so a heavy archetype does not need its own rig.
 */
export function buildHumanoid(palette: HumanoidPalette = DEFAULT_HUMANOID, bulk = 1): THREE.BufferGeometry {
  const p = palette
  const w = bulk
  const parts: THREE.BufferGeometry[] = [
    // legs: boot, shin, thigh — feet flat on y = 0
    box(0.17, 0.09, 0.26, -0.11, 0.045, -0.02, p.boot),
    box(0.17, 0.09, 0.26, 0.11, 0.045, -0.02, p.boot),
    box(0.13, 0.42, 0.13, -0.11, 0.3, 0, p.cloth),
    box(0.13, 0.42, 0.13, 0.11, 0.3, 0, p.cloth),
    box(0.16, 0.4, 0.16, -0.11, 0.7, 0, p.cloth),
    box(0.16, 0.4, 0.16, 0.11, 0.7, 0, p.cloth),

    // hips and torso
    box(0.34 * w, 0.2, 0.22, 0, 0.96, 0, p.accent),
    box(0.4 * w, 0.26, 0.24, 0, 1.16, 0, p.cloth),
    box(0.46 * w, 0.26, 0.26, 0, 1.36, 0, p.cloth),
    // a brighter band across the chest reads as a jacket front, not a back
    box(0.3 * w, 0.12, 0.02, 0, 1.36, -0.135, p.accent),

    // arms: shoulder, upper, forearm, hand
    box(0.13 * w, 0.14, 0.15, -0.29 * w, 1.4, 0, p.cloth),
    box(0.13 * w, 0.14, 0.15, 0.29 * w, 1.4, 0, p.cloth),
    box(0.11, 0.3, 0.11, -0.29 * w, 1.18, 0, p.cloth),
    box(0.11, 0.3, 0.11, 0.29 * w, 1.18, 0, p.cloth),
    box(0.1, 0.28, 0.1, -0.29 * w, 0.9, 0, p.skin),
    box(0.1, 0.28, 0.1, 0.29 * w, 0.9, 0, p.skin),
    box(0.1, 0.1, 0.11, -0.29 * w, 0.72, -0.01, p.skin),
    box(0.1, 0.1, 0.11, 0.29 * w, 0.72, -0.01, p.skin),

    // neck and head
    box(0.12, 0.08, 0.12, 0, 1.53, 0, p.skin),
    box(0.24, 0.26, 0.24, 0, 1.7, 0, p.skin),
    // hair: a cap over the crown and the back only, so the face stays clear
    box(0.26, 0.1, 0.26, 0, 1.82, 0, p.hair),
    box(0.26, 0.16, 0.06, 0, 1.7, 0.1, p.hair),
    // face: two eyes on -Z. Small, but they are what tells a player which way
    // the figure is looking.
    box(0.05, 0.04, 0.02, -0.055, 1.73, -0.125, 0x14181c),
    box(0.05, 0.04, 0.02, 0.055, 1.73, -0.125, 0x14181c),
    box(0.12, 0.03, 0.02, 0, 1.64, -0.125, 0x8a5a48)
  ]

  const positions: number[] = []
  const normals: number[] = []
  const colours: number[] = []
  const indices: number[] = []
  let offset = 0
  for (const part of parts) {
    const pos = part.getAttribute('position')
    const nor = part.getAttribute('normal')
    const col = part.getAttribute('color')
    const idx = part.getIndex()
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i))
      normals.push(nor.getX(i), nor.getY(i), nor.getZ(i))
      colours.push(col.getX(i), col.getY(i), col.getZ(i))
    }
    if (idx) for (let i = 0; i < idx.count; i++) indices.push(idx.getX(i) + offset)
    offset += pos.count
    part.dispose()
  }

  const merged = new THREE.BufferGeometry()
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
  merged.setIndex(indices)
  merged.computeBoundingSphere()
  return merged
}

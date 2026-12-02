import * as THREE from 'three'
import { Brain, INTENT, NPC_STATE } from './brain'

/**
 * NPCs.
 *
 * One InstancedMesh for every figure in the world, so a crowd costs one draw
 * call rather than five per person. The decision layer is the brain from
 * `apex-ai`; this file is only movement, terrain following and the instance
 * matrix.
 */

export interface NpcView {
  x: number
  y: number
  z: number
  heading: number
  state: number
  alert: number
}

interface Npc extends NpcView {
  brain: Brain
  speed: number
  homeX: number
  homeZ: number
  /** Knockback, metres per second. Decays; the brain does not control it. */
  vx: number
  vz: number
  /** Walk cycle phase, so the figure bobs instead of gliding. */
  gait: number
  hp: number
  /** Seconds until this NPC gets back up. Zero means standing. */
  downTimer: number
  /** Seconds until it can swing again. */
  attackCooldown: number
  /** Seconds since it was last hit, for the flash. */
  hitFlash: number
}

const COLOURS = [0xc98f68, 0x7d8fa6, 0xa87f95, 0x6f9b7d]

export class NpcManager {
  readonly mesh: THREE.InstancedMesh
  readonly npcs: Npc[] = []
  private groundY: (x: number, z: number) => number
  private matrix = new THREE.Matrix4()
  private quat = new THREE.Quaternion()
  private euler = new THREE.Euler()
  private position = new THREE.Vector3()
  private scale = new THREE.Vector3(1, 1, 1)
  private noise = 0
  private colour = new THREE.Color()
  /** Called when a standing NPC lands a hit on the player. */
  onAttack: ((damage: number) => void) | null = null
  /** Called when an NPC goes down, with how many are down right now. */
  onDown: ((downed: number) => void) | null = null
  private downed = 0

  constructor(count: number, groundY: (x: number, z: number) => number, centre: { x: number; z: number }) {
    this.groundY = groundY
    this.mesh = new THREE.InstancedMesh(buildFigure(), figureMaterial(), count)
    this.mesh.name = 'npcs'
    this.mesh.frustumCulled = true
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true

    const colour = new THREE.Color()
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4
      const radius = 9 + Math.random() * 30
      const x = centre.x + Math.cos(angle) * radius
      const z = centre.z + Math.sin(angle) * radius
      this.npcs.push({
        x,
        z,
        y: groundY(x, z),
        heading: Math.random() * Math.PI * 2,
        state: NPC_STATE.PATROL,
        alert: 0,
        brain: new Brain(0x51f0 + i * 7919),
        speed: 1.6 + Math.random() * 0.8,
        homeX: x,
        homeZ: z,
        vx: 0,
        vz: 0,
        gait: Math.random() * Math.PI * 2,
        hp: 100,
        downTimer: 0,
        attackCooldown: 0,
        hitFlash: 0
      })
      colour.setHex(COLOURS[i % COLOURS.length])
      this.mesh.setColorAt(i, colour)
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
  }

  /** Called by the power runtime so a cast is heard. */
  makeNoise(amount = 1): void {
    this.noise = Math.min(1, this.noise + amount)
  }

  /**
   * A power landed. Everyone inside the radius is thrown outward and everyone
   * who survives it is now very interested in the player.
   *
   * Without this, casting a shockwave moved crates and left the crowd standing
   * in it — the powers were weather, not weapons.
   */
  applyBlast(
    x: number,
    y: number,
    z: number,
    radius: number,
    strength: number
  ): { hit: number; downed: number } {
    let hit = 0
    let downed = 0
    for (const npc of this.npcs) {
      if (npc.downTimer > 0) continue
      const dx = npc.x - x
      const dz = npc.z - z
      const dy = npc.y - y
      const distance = Math.hypot(dx, dy, dz)
      if (distance > radius) continue

      hit++
      const falloff = 1 - distance / radius
      const push = (strength / 420) * falloff
      const len = Math.hypot(dx, dz) || 1
      npc.vx += (dx / len) * push
      npc.vz += (dz / len) * push

      // Damage falls off the same way the push does: standing at the edge of a
      // shockwave should hurt, not kill.
      npc.hp -= strength * falloff * 0.035
      npc.hitFlash = 0.25
      npc.brain.alert = 1
      this.noise = 1

      if (npc.hp <= 0) {
        npc.downTimer = 9
        npc.hp = 0
        downed++
        this.downed++
      }
    }
    if (downed > 0) this.onDown?.(this.downed)
    return { hit, downed }
  }

  update(dt: number, player: { x: number; y: number; z: number }, playerSpeed: number): void {
    this.noise = Math.max(0, this.noise - dt * 0.8)

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i]
      const dx = player.x - npc.x
      const dz = player.z - npc.z
      const distance = Math.hypot(dx, dz)

      // Down and out: no decisions, no movement, back on their feet in a while.
      if (npc.downTimer > 0) {
        npc.downTimer -= dt
        npc.vx *= 0.9
        npc.vz *= 0.9
        npc.x += npc.vx * dt
        npc.z += npc.vz * dt
        npc.y = this.groundY(npc.x, npc.z)

        if (npc.downTimer <= 0) {
          npc.hp = 100
          npc.brain.alert = 0.4
          this.downed = Math.max(0, this.downed - 1)
        }
        // Flat on the ground reads as downed without a second mesh.
        this.euler.set(Math.PI / 2, npc.heading, 0, 'YXZ')
        this.quat.setFromEuler(this.euler)
        this.position.set(npc.x, npc.y + 0.2, npc.z)
        this.matrix.compose(this.position, this.quat, this.scale)
        this.mesh.setMatrixAt(i, this.matrix)
        this.applyTint(i, npc)
        continue
      }

      const intent = npc.brain.tick(distance, playerSpeed, this.noise, dt)
      npc.state = npc.brain.state
      npc.alert = npc.brain.alert

      const toPlayer = Math.atan2(dx, dz)
      const away = toPlayer + Math.PI
      let heading = npc.heading
      let speed = npc.speed

      if (intent & INTENT.APPROACH) heading = toPlayer
      else if (intent & INTENT.RETREAT) heading = away
      else if (intent & INTENT.WANDER) heading = npc.heading + npc.brain.wander * dt
      else speed = 0

      if (intent & INTENT.SPRINT) speed *= 2.4
      // Investigating has to actually close the distance, or a curious NPC
      // wanders at walking pace and never arrives.
      else if (intent & INTENT.APPROACH) speed *= 1.7

      // Turn towards the target heading rather than snapping to it.
      let delta = heading - npc.heading
      while (delta > Math.PI) delta -= Math.PI * 2
      while (delta < -Math.PI) delta += Math.PI * 2
      npc.heading += delta * Math.min(1, dt * 4)

      npc.x += Math.sin(npc.heading) * speed * dt + npc.vx * dt
      npc.z += Math.cos(npc.heading) * speed * dt + npc.vz * dt
      npc.y = this.groundY(npc.x, npc.z)

      // Retaliation: close enough and alert enough means it swings.
      npc.attackCooldown = Math.max(0, npc.attackCooldown - dt)
      if (npc.state === NPC_STATE.ATTACK && npc.attackCooldown === 0 && distance < 3.4) {
        npc.attackCooldown = 1.1
        this.onAttack?.(7)
      }

      // Knockback decays; it is a push, not a permanent velocity.
      const damping = Math.exp(-dt * 3.2)
      npc.vx *= damping
      npc.vz *= damping

      // A walk cycle, so a moving figure bobs instead of gliding.
      npc.gait += dt * (2.4 + speed * 1.6)
      const bob = speed > 0.1 ? Math.abs(Math.sin(npc.gait)) * 0.06 : 0

      this.euler.set(0, npc.heading, 0, 'YXZ')
      this.quat.setFromEuler(this.euler)
      this.position.set(npc.x, npc.y + bob, npc.z)
      this.matrix.compose(this.position, this.quat, this.scale)
      this.mesh.setMatrixAt(i, this.matrix)
      this.applyTint(i, npc)
    }

    this.mesh.instanceMatrix.needsUpdate = true
  }

  /** Flash white for a moment after a hit; colour-coded otherwise. */
  private applyTint(index: number, npc: Npc): void {
    npc.hitFlash = Math.max(0, npc.hitFlash - 0.016)
    if (npc.hitFlash > 0) this.colour.setHex(0xffd9c0)
    else this.colour.setHex(COLOURS[index % COLOURS.length])
    this.mesh.setColorAt(index, this.colour)
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
  }

  get count(): number {
    return this.npcs.length
  }

  get standing(): number {
    return this.npcs.reduce((n, npc) => (npc.downTimer > 0 ? n : n + 1), 0)
  }

  get knockedOut(): number {
    return this.downed
  }

  get alerted(): number {
    return this.npcs.reduce((n, npc) => (npc.state >= NPC_STATE.INVESTIGATE ? n + 1 : n), 0)
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
  }
}

/** A low-poly figure: one geometry, one material, one draw call for all of them. */
function buildFigure(): THREE.BufferGeometry {
  const parts = [
    new THREE.BoxGeometry(0.34, 0.62, 0.2).translate(0, 0.34, 0),
    new THREE.BoxGeometry(0.14, 0.4, 0.14).translate(-0.1, -0.13, 0),
    new THREE.BoxGeometry(0.14, 0.4, 0.14).translate(0.1, -0.13, 0),
    new THREE.SphereGeometry(0.13, 8, 6).translate(0, 0.78, 0)
  ]
  for (const p of parts) p.deleteAttribute('uv')
  const merged = mergeGeometriesSimple(parts)
  for (const p of parts) p.dispose()
  // The parts are modelled around their own centre; lift the whole figure so its
  // feet sit on y = 0, which is where the terrain height puts it.
  merged.translate(0, 0.33, 0)
  merged.computeBoundingSphere()
  return merged
}

function mergeGeometriesSimple(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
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
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setIndex(indices)
  geometry.computeBoundingSphere()
  return geometry
}

function figureMaterial(): THREE.Material {
  return new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.05 })
}

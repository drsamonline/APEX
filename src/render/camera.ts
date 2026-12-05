import * as THREE from 'three'
import type { QueryWorld } from '../physics/query-world'

/**
 * Third-person orbit rig with spring damping and camera-collision pull-in.
 *
 * The pull-in is the first real consumer of the main-thread query world: a
 * synchronous ray from the player to the ideal camera position, resolved inside
 * the frame with no worker round trip.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera
  distance = 8.6
  minDistance = 1.4
  private currentDistance = 6.8
  /** Trauma, 0..1. Shake is trauma squared, so a light hit barely moves and a
   *  heavy one punches. Hits add; they never reset. */
  private trauma = 0
  private shakeClock = 0
  /** Accessibility: 0 disables shake entirely, 1 is full strength. */
  shakeStrength = 1

  /** Current trauma, for tests and the debug surface. */
  get traumaNow(): number {
    return this.trauma
  }
  private target = new THREE.Vector3(0, 2, 0)
  private desired = new THREE.Vector3()
  private lookAt = new THREE.Vector3()
  private smoothedLook = new THREE.Vector3(0, 1.2, 0)
  /** Eased lead, so a direction flip does not whip the camera. */
  private lead = new THREE.Vector3()
  /** Set by snap(); consumed by the next update, which has a fresh target. */
  private needsSnap = false
  private lastTargetX = Number.NaN
  private lastTargetZ = Number.NaN

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(68, aspect, 0.1, 1200)
    this.camera.position.set(0, 6, 12)
  }

  /**
   * Hard-cut the smoothing state.
   *
   * A smoothed camera that is teleported whips across the whole level instead of
   * arriving. Reset it and the cut is invisible.
   */
  snap(): void {
    // Only raise a flag: the target here is still last frame's, so cutting to it
    // would put the camera where the player used to be. The next update has the
    // real target and cuts there instead.
    this.needsSnap = true
    this.lead.set(0, 0, 0)
  }

  /** Mouse wheel / pinch: pull the camera in or push it out. */
  zoom(delta: number): void {
    this.distance = Math.min(16, Math.max(3.5, this.distance + delta))
  }

  /**
   * Kick the camera. Decays on its own; call it on a hit.
   *
   * Amounts follow the tiers in `game-craft/game-feel`: 0.10-0.20 for a small
   * event, 0.30-0.50 for a normal hit, 0.70-1.00 for a blast or a death.
   */
  shake(amount: number): void {
    // With reduce-motion on, do not even accumulate: a zero-strength shake that
    // still reports trauma reads as a bug in the debug surface.
    if (this.shakeStrength <= 0) return
    this.trauma = Math.min(1, this.trauma + amount)
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect
    this.camera.updateProjectionMatrix()
  }

  update(
    playerX: number,
    playerY: number,
    playerZ: number,
    yaw: number,
    pitch: number,
    dt: number,
    query?: QueryWorld,
    vx = 0,
    vz = 0
  ): void {
    // Look-ahead: aim where the player is going, not where they are. Eased, so
    // a direction flip settles instead of snapping the framing sideways.
    const speed = Math.hypot(vx, vz)
    const leadScale = speed > 0.5 ? Math.min(2.6, speed * 0.16) / speed : 0
    this.lead.x += (vx * leadScale - this.lead.x) * (1 - Math.exp(-3.5 * dt))
    this.lead.z += (vz * leadScale - this.lead.z) * (1 - Math.exp(-3.5 * dt))

    const jump = Math.hypot(playerX - this.lastTargetX, playerZ - this.lastTargetZ)
    this.lastTargetX = playerX
    this.lastTargetZ = playerZ
    // A jump this large is a teleport, a respawn or an origin rebase, never a
    // player walking. Cut instead of smoothing, or the camera flies the whole
    // distance and the player watches the level scroll past.
    if (jump > 12) this.needsSnap = true

    this.target.set(playerX + this.lead.x, playerY, playerZ + this.lead.z)

    const cp = Math.cos(pitch)
    const sp = Math.sin(pitch)
    const dirX = Math.sin(yaw) * cp
    const dirY = -sp
    const dirZ = Math.cos(yaw) * cp

    // Pull in when the ideal position is inside geometry.
    let wanted = this.distance
    if (query?.ready) {
      const hit = query.cast(
        this.target.x,
        this.target.y + 1.2,
        this.target.z,
        dirX,
        dirY,
        dirZ,
        this.distance + 0.6
      )
      if (hit) wanted = Math.max(this.minDistance, hit.distance - 0.45)
    }

    // Fast out, slow in — avoids the camera popping back through walls.
    const rate = wanted < this.currentDistance ? 26 : 7
    this.currentDistance += (wanted - this.currentDistance) * (1 - Math.exp(-rate * dt))

    this.desired.set(
      this.target.x + dirX * this.currentDistance,
      this.target.y + 1.15 + dirY * this.currentDistance,
      this.target.z + dirZ * this.currentDistance
    )

    const smooth = 1 - Math.exp(-16 * dt)
    if (this.needsSnap) {
      this.currentDistance = this.distance
      this.camera.position.copy(this.desired)
      this.needsSnap = false
    } else {
      this.camera.position.lerp(this.desired, smooth)
    }

    // Shake is applied after the lerp and never fed back into it, so it cannot
    // accumulate into a permanent offset. Summed sines at unrelated rates read
    // as a shove; a random offset every frame reads as static.
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - 1.4 * dt)
      const s = this.trauma * this.trauma * this.shakeStrength
      this.shakeClock += dt * 34
      this.camera.position.x += 0.34 * s * Math.sin(this.shakeClock * 1.7)
      this.camera.position.y += 0.26 * s * Math.sin(this.shakeClock * 2.3)
      this.camera.position.z += 0.34 * s * Math.sin(this.shakeClock * 1.1)
    }

    this.lookAt.set(this.target.x, this.target.y + 1.05, this.target.z)
    this.smoothedLook.lerp(this.lookAt, 1 - Math.exp(-22 * dt))
    this.camera.lookAt(this.smoothedLook)
  }
}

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
  private shakeAmount = 0
  private target = new THREE.Vector3(0, 2, 0)
  private desired = new THREE.Vector3()
  private lookAt = new THREE.Vector3()
  private smoothedLook = new THREE.Vector3(0, 1.2, 0)

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(68, aspect, 0.1, 1200)
    this.camera.position.set(0, 6, 12)
  }

  /** Mouse wheel / pinch: pull the camera in or push it out. */
  zoom(delta: number): void {
    this.distance = Math.min(16, Math.max(3.5, this.distance + delta))
  }

  /** Kick the camera. Decays on its own; call it on a hit. */
  shake(amount: number): void {
    this.shakeAmount = Math.min(0.6, this.shakeAmount + amount)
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
    query?: QueryWorld
  ): void {
    this.target.set(playerX, playerY, playerZ)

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
    this.camera.position.lerp(this.desired, smooth)

    this.lookAt.set(this.target.x, this.target.y + 1.05, this.target.z)
    this.smoothedLook.lerp(this.lookAt, 1 - Math.exp(-22 * dt))
    this.camera.lookAt(this.smoothedLook)
  }
}

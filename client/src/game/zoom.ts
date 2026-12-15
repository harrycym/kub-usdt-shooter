// Hold to zoom the world camera. Resize still owns the field of view and aspect.
import type { PerspectiveCamera } from 'three'

const MAGNIFICATION = 1.5
const RESPONSE = 22

export class DesktopZoom {
  private down = false
  private normal: number | null = null

  press(): void { this.down = true }
  release(): void { this.down = false }

  update(camera: Pick<PerspectiveCamera, 'zoom' | 'updateProjectionMatrix'>, dt: number, canZoom: boolean): void {
    if (!canZoom) this.release()
    if (this.normal === null) {
      if (!this.down) return
      this.normal = camera.zoom
    }
    const target = this.down ? this.normal * MAGNIFICATION : this.normal
    const next = target + (camera.zoom - target) * Math.exp(-RESPONSE * dt)
    const zoom = Math.abs(next - target) < 0.0005 ? target : next
    if (!this.down && zoom === target) this.normal = null
    if (zoom === camera.zoom) return
    camera.zoom = zoom
    camera.updateProjectionMatrix()
  }
}

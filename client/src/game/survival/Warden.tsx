import { useEffect, useRef } from 'react'
import { AdditiveBlending, DoubleSide, Group, Mesh, MeshBasicMaterial, RingGeometry } from 'three'
import { SHOCK_RADIUS, SHOCK_SECONDS, TICK_RATE, inShock } from '@killpot/shared'
import type { Game } from '../game.ts'
import { getState } from '../store.ts'

function ring(radius: number, width: number, color: number, alpha = 1) {
  const geometry = new RingGeometry(radius - width, radius, 64)
  const material = new MeshBasicMaterial({
    color, transparent: true, opacity: alpha, blending: AdditiveBlending, side: DoubleSide, depthWrite: false,
  })
  const mesh = new Mesh(geometry, material)
  mesh.rotation.x = -Math.PI / 2
  return mesh
}

/** Effects follow the room clock. Evading, mitigation and damage stay on the server. */
export function Warden({ game, id }: { game: Game; id: number }) {
  const warning = useRef<HTMLDivElement>(null)
  const clock = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const root = new Group()
    root.name = 'WardenSignals'
    const halo = ring(0.58, 0.08, 0xff3525)
    const crown = ring(0.46, 0.035, 0xffb637)
    const zone = new Group()
    const edge = ring(SHOCK_RADIUS, 0.16, 0xff2618)
    const fill = ring(SHOCK_RADIUS, SHOCK_RADIUS, 0xff281a, 0.15)
    const countdown = ring(SHOCK_RADIUS, 0.1, 0xff962d)
    zone.add(edge, fill, countdown)
    root.add(zone, halo, crown)
    game.scene.add(root)
    let frame = 0
    const draw = () => {
      const { survival, alive } = getState()
      const r = game.remotes.all.get(id)
      const time = game.roomTick / TICK_RATE
      halo.visible = crown.visible = !!r?.alive
      if (r) {
        halo.position.set(r.x, r.y + 2.04 + Math.sin(time * 4) * 0.05, r.z)
        crown.position.copy(halo.position)
        crown.position.y += 0.08
        halo.rotation.z = 0.3 * Math.sin(time * 3)
        crown.rotation.z = -halo.rotation.z
      }
      const shock = survival?.shock
      zone.visible = !!shock
      if (warning.current) warning.current.hidden = !shock || !alive
      if (shock) {
        const left = Math.max(0, (shock.at - game.roomTick) / TICK_RATE)
        const progress = Math.min(1, left / SHOCK_SECONDS)
        zone.position.set(shock.x, shock.y + 0.055, shock.z)
        countdown.scale.setScalar(Math.max(0.01, progress))
        fill.material.opacity = 0.15 + (1 - progress) * 0.2
        if (warning.current && clock.current && alive) {
          const danger = inShock(game.self.state, shock)
          warning.current.dataset.danger = String(danger)
          clock.current.textContent = (danger ? (left < 0.47 ? 'Jump now' : 'Move out') : 'Clear') + ' · ' + left.toFixed(1) + 's'
        }
      }
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => {
      cancelAnimationFrame(frame)
      root.removeFromParent()
      for (const mesh of [edge, fill, countdown, halo, crown]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
    }
  }, [game, id])
  return <div className="sv-shock" ref={warning} hidden>
    Shockwave <span ref={clock} />
  </div>
}

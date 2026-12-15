// Project health labels in the final camera. Only the nearest unseen enemy gets a bearing.
import { useEffect, useRef } from 'react'
import { Vector3 } from 'three'
import { clearLine, type SurvivalState, type Survivor } from '@killpot/shared'
import type { Game } from '../game.ts'
import { useGame } from '../store.ts'

export function Markers({ game, run, self }: { game: Game; run: SurvivalState; self: Survivor }) {
  const players = useGame(s => s.players)
  const root = useRef<HTMLDivElement>(null)
  const arrow = useRef<HTMLDivElement>(null)
  const down = self.hp <= 0
  useEffect(() => {
    if (!root.current || !arrow.current) return
    const labels = root.current.children
    const bearing = arrow.current
    const point = new Vector3()
    let frame = 0
    const update = () => {
      const camera = game.camera
      const eye = camera.position
      let visible = false
      let nearest = Infinity
      let angle = 0
      for (let i = 0; i < labels.length; i++) {
        const el = labels[i] as HTMLElement
        const r = game.remotes.all.get(Number(el.dataset.id))
        if (!r?.alive) { el.hidden = true; continue }
        point.set(r.x, r.y + (r.crouched ? 1.58 : el.dataset.type === 'boss' ? 2.37 : 2.04), r.z).project(camera)
        el.hidden = point.z > 1 || point.z < -1 || Math.abs(point.x) > 0.97 || Math.abs(point.y) > 0.94
          || !clearLine(eye.x, eye.y, eye.z, r.x, r.y + (r.crouched ? 0.95 : 1.44), r.z, game.self.map)
        if (!el.hidden) {
          el.style.transform = 'translate3d(' + Math.round((point.x + 1) * innerWidth / 2) + 'px,' +
            Math.round((1 - point.y) * innerHeight / 2) + 'px,0) translate(-50%,-100%)'
          if (r.info.bot) visible = true
        } else if (r.info.bot) {
          const dx = r.x - eye.x, dz = r.z - eye.z
          const distance = dx * dx + dz * dz
          if (distance < nearest) {
            nearest = distance
            angle = game.input.yaw - Math.atan2(-dx, -dz)
          }
        }
      }
      bearing.hidden = down || visible || !Number.isFinite(nearest)
      if (!bearing.hidden) bearing.style.rotate = angle + 'rad'
      frame = requestAnimationFrame(update)
    }
    update()
    return () => cancelAnimationFrame(frame)
  }, [game, down])
  return <>
    <div className="sv-tags" ref={root}>
      {[...run.enemies, ...run.team].filter(p => p.id !== self.id && p.hp > 0).map(p =>
        <div key={p.id} data-id={p.id} data-type={'kind' in p ? p.kind : 'ally'}>
          <span>{players.find(q => q.id === p.id)?.name}</span>
          <i style={{ width: 100 * p.hp / p.maxHp + '%' }} />
        </div>)}
    </div>
    <div className="sv-bearing" ref={arrow} aria-hidden="true" />
  </>
}

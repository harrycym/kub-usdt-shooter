// Landscape phone: the left thumb walks, the right one looks, and three big buttons do the rest.
import { useRef, useState, type PointerEvent } from 'react'
import type { Game } from '../game/game.ts'
import { useGame } from '../game/store.ts'
import { TEXT } from './text.ts'

/** Pixels from the center of the stick to its edge. */
const REACH = 56

const capture = (e: PointerEvent) => { try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* already gone */ } }

export function TouchControls({ game }: { game: Game }) {
  const autoFire = useGame((s) => s.autoFire)
  return (
    <div className="touch" data-testid="touch">
      <Stick game={game} />
      <LookArea game={game} className="look-area" />
      <LookArea game={game} className="fire" button="fire" label={TEXT.touch.fire} />
      <LookArea game={game} className="jump" button="jump" label={TEXT.touch.jump} />
      <LookArea game={game} className="reload" button="reload" label={TEXT.touch.reload} />
      <button aria-pressed={autoFire} className={`auto${autoFire ? ' on' : ''}`} onClick={() => game.set('autoFire', !autoFire)}>{TEXT.settings.autoFire}</button>
    </div>
  )
}

/** Appears where the thumb lands, so nobody has to look for it. */
function Stick({ game }: { game: Game }) {
  const origin = useRef<{ id: number; x: number; y: number } | null>(null)
  const [at, setAt] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null)
  const move = (e: PointerEvent) => {
    const o = origin.current
    if (!o || o.id !== e.pointerId) return
    let dx = e.clientX - o.x
    let dy = e.clientY - o.y
    const far = Math.hypot(dx, dy)
    if (far > REACH) { dx *= REACH / far; dy *= REACH / far }
    game.input.stick.x = dx / REACH
    game.input.stick.y = -dy / REACH
    setAt({ x: o.x, y: o.y, dx, dy })
  }
  const end = (e: PointerEvent) => {
    if (origin.current?.id !== e.pointerId) return
    origin.current = null
    game.input.stick.x = game.input.stick.y = 0
    setAt(null)
  }
  return (
    <div
      className="stick-area" onPointerMove={move} onPointerUp={end} onPointerCancel={end}
      onPointerDown={(e) => {
        if (origin.current) return
        capture(e)
        origin.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
        setAt({ x: e.clientX, y: e.clientY, dx: 0, dy: 0 })
      }}
    >
      <div className={`stick${at ? ' held' : ''}`} style={at ? { left: at.x, top: at.y } : undefined}>
        <i style={{ translate: `${at?.dx ?? 0}px ${at?.dy ?? 0}px` }} />
      </div>
    </div>
  )
}

/** Any finger on the right side turns the view, also the one that is holding a button. */
function LookArea({ game, className, button, label }: {
  game: Game; className: string; button?: 'fire' | 'jump' | 'reload'; label?: string
}) {
  const last = useRef<{ id: number; x: number; y: number } | null>(null)
  const [held, setHeld] = useState(false)
  const hold = (on: boolean) => {
    if (button) game.input.touch[button] = on
    setHeld(on)
  }
  const end = (e: PointerEvent) => {
    if (last.current?.id !== e.pointerId) return
    last.current = null
    hold(false)
  }
  return (
    <div
      className={`${className}${held ? ' held' : ''}`} role={button && 'button'} aria-label={label}
      onPointerDown={(e) => {
        if (last.current) return
        capture(e)
        last.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
        hold(true)
      }}
      onPointerMove={(e) => {
        const l = last.current
        if (!l || l.id !== e.pointerId) return
        game.input.swipe(e.clientX - l.x, e.clientY - l.y)
        l.x = e.clientX
        l.y = e.clientY
      }}
      onPointerUp={end} onPointerCancel={end}
    >
      {button && <i />}
    </div>
  )
}

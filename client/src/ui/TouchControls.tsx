// Landscape phone: the left thumb walks, the right one looks, and the action buttons stay within reach.
import { useRef, useState, type PointerEvent } from 'react'
import { WEAPONS, isKnife } from '@killpot/shared'
import type { Game } from '../game/game.ts'
import { useGame } from '../game/store.ts'
import { TEXT } from './text.ts'

/** Pixels from the center of the stick to its edge. */
const REACH = 56

const capture = (e: PointerEvent) => { try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* already gone */ } }

export function TouchControls({ game }: { game: Game }) {
  const crouched = useGame(s => s.crouched)
  const alive = useGame(s => s.alive)
  const knife = useGame(s => isKnife(s.players.find(p => p.id === s.me)?.weapon))
  const primary = useGame(s => s.weaponModels[s.weapon] === 'ready' ? s.weapon : 'gun')
  const secondary = useGame(s => s.knife)
  const next = WEAPONS[knife ? primary : secondary].name
  const third = useGame(s => s.thirdPerson)
  const toggle = () => { game.input.touch.crouch = !crouched }
  return (
    <div className="touch" data-testid="touch">
      <Stick game={game} />
      <LookArea game={game} className="look-area" />
      <LookArea game={game} className="fire" button="fire" label={TEXT.touch.fire} />
      <LookArea game={game} className="jump" button="jump" label={TEXT.touch.jump} />
      {!knife && <LookArea game={game} className="reload" button="reload" label={TEXT.touch.reload} />}
      <button className="touch-view" data-testid="camera" disabled={!alive}
        aria-label={third ? TEXT.view.toFirst : TEXT.view.toThird} onClick={() => game.changeView()}>
        <svg width="22" height="17" viewBox="0 0 24 19" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M2 5h5l2-3h6l2 3h5v12H2z" strokeLinejoin="round" />
          <circle cx="12" cy="10.5" r="3.4" />
        </svg>
        {third ? TEXT.view.first : TEXT.view.third}
      </button>
      <button className="touch-swap" data-testid="swap" disabled={!alive}
        aria-label={TEXT.slot.equip(next)} onClick={() => game.swapTouchSlot()}>
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M2 6h15l-4-4M18 14H3l4 4" strokeLinejoin="round" />
        </svg>
        {next}
      </button>
      <button className="crouch" data-testid="crouch" disabled={!alive} aria-pressed={crouched}
        aria-label={TEXT.touch.crouch} onPointerDown={e => { if (e.button === 0) toggle() }}
        onClick={e => { if (!e.detail) toggle() }} onContextMenu={e => e.preventDefault()}>
        <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={crouched ? 'M5 12l7-7 7 7M12 5v14M4 22h16' : 'M5 10l7 7 7-7M12 3v14M4 21h16'} />
        </svg>
        {crouched ? TEXT.touch.stand : TEXT.touch.crouch}
      </button>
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
      className="stick-area" onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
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
    if (button && on) game.input.press(button)
    else if (button) game.input.touch[button] = false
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
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
    >
      {button === 'reload' ? <>
        <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 4v6h-6M20 10a8.4 8.4 0 1 0-.8 7" />
        </svg>
        {label}
      </> : button && <i />}
    </div>
  )
}

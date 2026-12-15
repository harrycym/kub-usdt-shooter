import { useEffect, useRef, useState } from 'react'
import type { Result } from '@killpot/shared'
import { matches } from '../game/bindings.ts'
import { useGame } from '../game/store.ts'
import { TEXT } from './text.ts'
import './results.css'

type Row = Omit<Result, 'change'> & { change?: number }

export function Standings({ rows, me, duel }: { rows: Row[]; me: number; duel?: boolean }) {
  return (
    <table aria-label={TEXT.standings}>
      <thead><tr>
        <th scope="col">#</th><th scope="col">{TEXT.columns.name}</th>
        <th scope="col">{TEXT.columns.kills}</th><th scope="col">{TEXT.columns.deaths}</th>
        {!duel && <th scope="col">{TEXT.columns.chips}</th>}
      </tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.id} className={r.id === me ? 'me' : ''}>
            <td>{i + 1}</td>
            <th scope="row"><span>{r.name}</span>{r.id === me ? <em>{TEXT.you}</em> : r.bot && <em>{TEXT.bot}</em>}</th>
            <td>{r.kills}</td><td>{r.deaths}</td>
            {!duel && <td>{r.chips} {r.change != null && <span className="delta">{TEXT.delta(r.change)}</span>}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function LiveTable() {
  const players = useGame(s => s.players)
  const me = useGame(s => s.me)
  const duel = useGame(s => !!s.duel)
  // Match the server's final ranking without reordering the shared roster.
  const rows = [...players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
  return (
    <div className="live-board" data-testid="live-standings">
      <div className="standings">
        <div className="kicker"><i className="bars" />{TEXT.standings}</div>
        <Standings rows={rows} me={me} duel={duel} />
      </div>
    </div>
  )
}

// Mounted only during play with a captured mouse or a closed touch menu.
export function LiveStandings({ touch = false }: { touch?: boolean }) {
  const [held, setHeld] = useState(false)
  const pointer = useRef<{ id: number; start: number } | null>(null)
  const hide = () => { pointer.current = null; setHeld(false) }
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!matches('scores', e.code) || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches('input, textarea, select'))) return
      e.preventDefault()
      if (!e.repeat) setHeld(true)
    }
    const up = (e: KeyboardEvent) => { if (matches('scores', e.code)) hide() }
    if (!touch) {
      addEventListener('keydown', down)
      addEventListener('keyup', up)
    }
    addEventListener('blur', hide)
    document.addEventListener('visibilitychange', hide)
    return () => {
      removeEventListener('keydown', down)
      removeEventListener('keyup', up)
      removeEventListener('blur', hide)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [touch])

  return <>
    {touch && <button className="touch-scores" data-testid="scores" aria-label={TEXT.holdScores}
      aria-expanded={held} onPointerDown={e => {
        if (pointer.current) return
        if (held) { hide(); return }
        e.currentTarget.setPointerCapture(e.pointerId)
        pointer.current = { id: e.pointerId, start: e.timeStamp }
        setHeld(true)
      }} onPointerUp={e => {
        if (pointer.current?.id !== e.pointerId) return
        // A tap pins the board. Holding gives a quick peek until release.
        if (e.timeStamp - pointer.current.start >= 280) hide()
        pointer.current = null
      }} onPointerCancel={hide}
      onLostPointerCapture={e => { if (pointer.current?.id === e.pointerId) hide() }}
      onClick={e => { if (e.detail === 0) setHeld(value => !value) }}
      onContextMenu={e => e.preventDefault()}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M2 10h5v11H2zm7-7h6v18H9zm8 11h5v7h-5z" />
      </svg>
    </button>}
    {touch && held && <div className="dismiss-scores" onPointerDown={hide} />}
    {held && <LiveTable />}
  </>
}

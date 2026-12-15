import { useEffect, useState } from 'react'
import type { Result } from '@killpot/shared'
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
  const hide = () => setHeld(false)
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return
      e.preventDefault()
      if (!e.repeat) setHeld(true)
    }
    const up = (e: KeyboardEvent) => { if (e.code === 'Tab') hide() }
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
        e.currentTarget.setPointerCapture(e.pointerId)
        setHeld(true)
      }} onPointerUp={hide} onPointerCancel={hide} onLostPointerCapture={hide}
      onContextMenu={e => e.preventDefault()}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M2 10h5v11H2zm7-7h6v18H9zm8 11h5v7h-5z" />
      </svg>
    </button>}
    {held && <LiveTable />}
  </>
}

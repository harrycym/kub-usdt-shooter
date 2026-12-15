import { useEffect, useState } from 'react'
import { POWER, type SurvivalState } from '@killpot/shared'
import { matches } from '../bindings.ts'
import { useGame } from '../store.ts'

/** Squad totals stay visible even after a teammate leaves. Individual rows show connected guests. */
export function SquadBoard({ run }: { run: SurvivalState }) {
  const players = useGame(s => s.players)
  const me = useGame(s => s.me)
  const touch = useGame(s => s.touch)
  const [visible, show] = useState(false)
  useEffect(() => {
    const hold = (e: KeyboardEvent) => {
      if (e.isComposing || e.altKey || e.metaKey || e.ctrlKey || !matches('scores', e.code)) return
      e.preventDefault()
      show(true)
    }
    const hide = () => show(false)
    const up = (e: KeyboardEvent) => { if (matches('scores', e.code)) hide() }
    if (!touch) {
      addEventListener('keydown', hold)
      addEventListener('keyup', up)
    }
    addEventListener('blur', hide)
    document.addEventListener('visibilitychange', hide)
    return () => {
      removeEventListener('keydown', hold)
      removeEventListener('keyup', up)
      removeEventListener('blur', hide)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [touch])
  return <>
    {touch && <button className="touch-scores" data-testid="scores" aria-label="Squad stats"
      aria-expanded={visible} onClick={() => show(value => !value)}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
        <path d="M2 12h5v9H2zm7-9h6v18H9zm8 5h5v13h-5z" />
      </svg>
    </button>}
    {touch && visible && <div className="dismiss-scores" onPointerDown={() => show(false)} />}
    {visible && <div className="live-board" data-testid="live-standings">
      <div className="standings">
        <div className="kicker">Survival · Wave {run.wave} · {run.total} squad kills</div>
        <table aria-label="Squad stats">
          <thead><tr>{['#', 'Player', 'Kills', 'HP', 'Armor', 'Damage', 'Points'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>
            {run.team.map((p, i) => {
              const player = players.find(q => q.id === p.id)
              return <tr key={p.id} className={p.id === me ? 'me' : ''}>
                <td>{i + 1}</td><th scope="row"><span>{player?.name}</span>{p.id === me && <em>You</em>}</th>
                <td>{player?.kills}</td><td>{p.hp || 'Down'}</td><td>{p.armor}</td><td>+{p.power * POWER}%</td><td>{p.points}</td>
              </tr>
            })}
          </tbody>
        </table>
      </div>
    </div>}
  </>
}

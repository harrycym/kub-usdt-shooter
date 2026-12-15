import { useState } from 'react'
import type { Game } from '../game/game.ts'
import { useGame } from '../game/store.ts'
import { ChainLink } from './Hud.tsx'
import { TEXT } from './text.ts'
import './results.css'

const delta = (value: number) => (value > 0 ? '+' : '') + value

export function EndScreen({ game }: { game: Game }) {
  const trio = useGame(s => s.room.startsWith('trio-'))
  const results = useGame(s => s.results)
  const records = useGame(s => s.records)
  const me = useGame(s => s.me)
  const left = useGame(s => s.left)
  const locked = useGame(s => s.locked)
  const [ready, setReady] = useState(false)
  const [history, setHistory] = useState(false)
  const first = results?.[0]
  const rank = results?.findIndex(r => r.id === me) ?? -1
  const mine = results?.[rank]

  // The existing room restarts everyone together. Capture the mouse during the
  // gesture, so desktop players don't have to click a second time at the bell.
  if (!first || ready || locked) return (
    <section className="duel-screen" data-testid="ready">
      <div className="duel-box">
        <strong>{trio ? TEXT.trio.title : TEXT.free}</strong>
        <h2>{TEXT.next(left)}</h2>
        {locked ? <kbd>{TEXT.unlock}</kbd> : <div className="duel-actions">
          {first && <button onClick={() => setReady(false)}>{TEXT.standings}</button>}
          <button onClick={() => game.leave()}>{TEXT.lobby}</button>
        </div>}
      </div>
    </section>
  )
  return (
    <section className="after" data-testid="end">
      <div className="scoreboard">
        <div className="round-summary">
          <div className="kicker"><i className="bars" />{trio ? TEXT.trio.title : TEXT.results}</div>
          <h2>{first.id === me ? TEXT.youWin : TEXT.winner(first.name)}</h2>
          {mine && <div className="totals">
            <div><small>{TEXT.rank}</small><b>#{rank + 1}</b></div>
            <div><small>{TEXT.columns.kills}</small><b>{mine.kills}</b></div>
            <div><small>{TEXT.net}</small><b>{delta(mine.change)}</b></div>
          </div>}
          <small>{TEXT.noValue}</small>
          {records.length > 0 && (
            <button aria-pressed={history} onClick={() => setHistory(!history)}>
              {history ? TEXT.standings : TEXT.records(records.length)}
            </button>
          )}
        </div>
        <div className="standings">
          {history ? <div className="history">
            <h3>{TEXT.yourKills}</h3>
            {records.map(k => <div key={k.key}>
              <span>{k.killer.name} › {k.victim.name}</span><ChainLink kill={k} />
            </div>)}
          </div> : <table aria-label={TEXT.standings}>
            <thead><tr>
              <th scope="col">#</th><th scope="col">{TEXT.columns.name}</th>
              <th scope="col">{TEXT.columns.kills}</th><th scope="col">{TEXT.columns.deaths}</th>
              <th scope="col">{TEXT.columns.chips}</th>
            </tr></thead>
            <tbody>
              {results.map((r, i) => (
                <tr key={r.id} className={r.id === me ? 'me' : ''}>
                  <td>{i + 1}</td>
                  <th scope="row"><span>{r.name}</span>{r.id === me ? <em>{TEXT.you}</em> : r.bot && <em>{TEXT.bot}</em>}</th>
                  <td>{r.kills}</td><td>{r.deaths}</td>
                  <td>{r.chips} <span className="delta">{delta(r.change)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>}
        </div>
        <div className="round-actions">
          <button data-testid="lobby" onClick={() => game.leave()}>{TEXT.lobby}</button>
          <span>{TEXT.next(left)}</span>
          <button className="primary" data-testid="again" onClick={() => { setReady(true); game.resume() }}>{TEXT.again}</button>
        </div>
      </div>
    </section>
  )
}

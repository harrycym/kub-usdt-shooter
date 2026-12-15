// Ten seconds between matches: who won, and the proof of my kills.
import type { Game } from '../game/game.ts'
import { useGame } from '../game/store.ts'
import { ChainLink } from './Hud.tsx'
import { Settings, Wallet } from './Pause.tsx'
import { TEXT } from './text.ts'

export function EndScreen({ game }: { game: Game }) {
  const results = useGame((s) => s.results)
  const records = useGame((s) => s.records)
  const me = useGame((s) => s.me)
  const left = useGame((s) => s.left)
  const first = results?.[0]
  return (
    <section className="end" data-testid="end">
      <h2>{first ? (first.id === me ? TEXT.youWin : TEXT.winner(first.name)) : TEXT.results}</h2>
      <table>
        <thead><tr><th>{TEXT.columns.name}</th><th>{TEXT.columns.kills}</th><th>{TEXT.columns.deaths}</th><th>{TEXT.columns.chips}</th></tr></thead>
        <tbody>
          {results?.map((r) => (
            <tr key={r.id} className={r.id === me ? 'me' : ''}>
              <td>{r.name} {r.id === me ? <em>{TEXT.you}</em> : r.bot && <em>{TEXT.bot}</em>}</td>
              <td>{r.kills}</td><td>{r.deaths}</td><td>{r.chips} ({r.change > 0 ? '+' : ''}{r.change})</td>
            </tr>
          ))}
        </tbody>
      </table>
      {records.length > 0 && (
        <div className="records"><small>{TEXT.yourKills}</small>
          {records.map((k) => <p key={k.key}>{k.killer.name} &gt; {k.victim.name} <ChainLink kill={k} /></p>)}
        </div>
      )}
      <Wallet game={game} />
      <Settings game={game} />
      <p className="next">{TEXT.next(left)} <button onClick={() => game.leave()}>{TEXT.leave}</button></p>
    </section>
  )
}

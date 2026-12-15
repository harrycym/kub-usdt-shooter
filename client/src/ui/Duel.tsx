import type { DuelState } from '@killpot/shared'
import type { Game } from '../game/game.ts'
import { useGame } from '../game/store.ts'
import { TEXT } from './text.ts'
import './duel.css'

const copy = TEXT.duel

export function DuelEntry({ disabled, onPlay }: { disabled: boolean; onPlay: () => void }) {
  return (
    <button className="duel-entry" data-testid="duel" disabled={disabled} onClick={onPlay}>
      <strong>{copy.title}</strong>
      <span>{copy.terms}</span>
    </button>
  )
}

export function Waiting({ game }: { game: Game }) {
  const left = useGame(s => s.left)
  const locked = useGame(s => s.locked)
  const connecting = useGame(s => s.status === 'connecting')
  return (
    <main className="duel-screen" data-testid="waiting">
      <div className="duel-box">
        <strong>{copy.title}</strong>
        <h2 role="status">{connecting ? TEXT.connecting : copy.waiting}</h2>
        <div className="search-clock">{connecting ? '···' : copy.seconds(left)}</div>
        <p>{copy.rules}</p>
        <p>{copy.terms}</p>
        <small>{copy.unlocked}</small>
        {locked ? <kbd>{copy.escape}</kbd> :
          <button data-testid="cancel" onClick={() => game.leave()}>{copy.cancel}</button>}
      </div>
    </main>
  )
}

export function DuelResult({ game, duel, replay }: { game: Game; duel: DuelState; replay: () => void }) {
  const results = useGame(s => s.results)
  const me = useGame(s => s.me)
  const { winner, reason, funds } = duel
  const timeout = reason === 'timeout'
  const title = timeout ? copy.timeout : reason === 'disconnect' ? copy.disconnected :
    winner === null ? copy.draw : winner === me ? TEXT.youWin : copy.defeat
  const detail = timeout ? copy.intact : funds?.status === 'refunded' ? copy.refund :
    funds?.status === 'paid' ? copy.paid : copy.unconfirmed
  return (
    <main className="duel-screen" data-testid="duel-end">
      <section className="duel-box">
        <strong>{copy.title}</strong>
        <h2>{title}</h2>
        {(reason === 'score' || reason === 'time') && <small>{copy[reason]}</small>}
        {!timeout && <div className="duel-scores">
          {results?.map(row => (
            <div key={row.id} className={row.id === winner ? 'won' : ''}>
              <b>{row.kills}</b>
              <span>{row.id === me ? TEXT.you : row.name}</span>
              <strong>{funds?.balances[row.id] != null && copy.balance(funds.balances[row.id])}</strong>
            </div>
          ))}
        </div>}
        <p role="status" data-testid="settlement">{detail}</p>
        <small>{copy.demo}</small>
        <div className="duel-actions">
          <button data-testid="lobby" onClick={() => game.leave()}>{TEXT.lobby}</button>
          <button className="primary" data-testid="rematch" onClick={() => { game.leave(); replay() }}>{copy.replay}</button>
        </div>
      </section>
    </main>
  )
}

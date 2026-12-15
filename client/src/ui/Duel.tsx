import { NETWORK, txLink, type DuelStake, type DuelState, type StakeSeat } from '@killpot/shared'
import type { Game } from '../game/game.ts'
import { useGame } from '../game/store.ts'
import { watchLink } from '../watch/store.ts'
import { CopyLink, Qr, shortLink } from './Qr.tsx'
import { TEXT } from './text.ts'
import './duel.css'

const copy = TEXT.duel

const solanaTx = (sig: string, network: DuelStake['network']) =>
  `https://explorer.solana.com/tx/${sig}${network === 'devnet' ? '?cluster=devnet' : ''}`

/** Opens this page inside the Phantom app (phones have no wallet in the normal browser). */
const phantomLink = () =>
  `https://phantom.app/ul/browse/${encodeURIComponent(location.href)}?ref=${encodeURIComponent(location.origin)}`

/** The duel's watch link and its code, so others can follow it on a phone or a big screen. */
export function WatchInvite() {
  const room = useGame(s => s.status === 'playing' && /^duel-\d+$/.test(s.room) ? s.room : '')
  const map = useGame(s => s.map)
  if (!room) return null
  const url = watchLink(room, map)
  return (
    <div className="watch-invite" data-testid="watch-invite">
      <Qr text={url} label={TEXT.watch.invite} />
      <div>
        <small>{TEXT.watch.invite}</small>
        <b>{shortLink(url)}</b>
        <CopyLink url={url} />
      </div>
    </div>
  )
}

export function DuelEntry({ disabled, onPlay }: { disabled: boolean; onPlay: () => void }) {
  const stakes = useGame(s => s.stakes)
  return (
    <button className="duel-entry" data-testid="duel" disabled={disabled} onClick={onPlay}>
      <strong>{stakes ? copy.staked(stakes.amount, stakes.network) : copy.title}</strong>
      <span>{stakes ? copy.stakedTerms(stakes.amount) : copy.terms}</span>
    </button>
  )
}

function SeatLine({ label, seat, network }: { label: string; seat?: StakeSeat; network: DuelStake['network'] }) {
  return (
    <div className={seat?.status === 'in' ? 'won' : ''}>
      <span>{label}</span>
      <strong data-testid={`seat-${label}`}>{seat ? copy.seat[seat.status] : '···'}</strong>
      {seat?.tx && <a href={solanaTx(seat.tx, network)} target="_blank" rel="noreferrer">{copy.stakeTx}</a>}
    </div>
  )
}

/** Staked duels: both players are in; each approves their stake in Phantom, then the match starts. */
export function Staking({ game, duel }: { game: Game; duel: DuelState }) {
  const me = useGame(s => s.me)
  const left = useGame(s => s.left)
  const staking = useGame(s => s.staking)
  const stake = duel.stake!
  const mine = stake.seats.find(x => x.id === me)
  const rival = stake.seats.find(x => x.id !== me)
  const done = mine?.status === 'in'
  const canStake = !!mine && !done && mine.status !== 'sending' && !staking.busy
  return (
    <main className="duel-screen" data-testid="staking">
      <div className="duel-box">
        <strong>{copy.staked(stake.amount, stake.network)}</strong>
        <h2 role="status">{done ? copy.rivalStaking : copy.stakeNow(stake.amount)}</h2>
        <div className="search-clock">{copy.seconds(left)}</div>
        <div className="duel-scores stake-seats">
          <SeatLine label={TEXT.you} seat={mine} network={stake.network} />
          <SeatLine label={copy.rival} seat={rival} network={stake.network} />
        </div>
        {!done && (
          <button className="primary" data-testid="stake" disabled={!canStake} onClick={() => game.stake()}>
            {staking.busy ? copy.seat.signing : copy.stakeButton(stake.amount)}
          </button>
        )}
        {staking.error && <p role="alert" data-testid="stake-error">{staking.error}</p>}
        {staking.noWallet && <>
          <p role="alert">{copy.noWallet}</p>
          <a className="button primary" href={phantomLink()}>{copy.openPhantom}</a>
        </>}
        <p>{copy.stakedTerms(stake.amount)}. {copy.rules}.</p>
        <small>{copy.feePaid} {copy.stakeRules}</small>
        <small>{copy.stakedDemo(stake.network)}</small>
        <WatchInvite />
        <button data-testid="cancel" onClick={() => game.leave()}>{copy.leaveStaking}</button>
      </div>
    </main>
  )
}

function Payout({ stake }: { stake: DuelStake }) {
  const text = stake.status === 'paid' ? copy.paidOut(stake.amount) : stake.status === 'refunded' ? copy.refundedOut :
    stake.status === 'failed' ? copy.payoutFailed : copy.paying
  return <>
    <p role="status" data-testid="settlement">{text}</p>
    <div className="duel-actions">
      {stake.payoutTx && <a href={solanaTx(stake.payoutTx, stake.network)} target="_blank" rel="noreferrer" data-testid="payout-tx">{copy.solanaTx}</a>}
      {stake.kubTx && <a href={txLink(NETWORK, stake.kubTx)} target="_blank" rel="noreferrer" data-testid="kub-tx">{copy.kubRecord}</a>}
    </div>
    <small>{copy.stakedDemo(stake.network)}</small>
  </>
}

export function Waiting({ game }: { game: Game }) {
  const stakes = useGame(s => s.stakes)
  const left = useGame(s => s.left)
  const locked = useGame(s => s.locked)
  const connecting = useGame(s => s.status === 'connecting')
  return (
    <main className="duel-screen" data-testid="waiting">
      <div className="duel-box">
        <strong>{stakes ? copy.staked(stakes.amount, stakes.network) : copy.title}</strong>
        <h2 role="status">{connecting ? TEXT.connecting : copy.waiting}</h2>
        <div className="search-clock">{connecting ? '···' : copy.seconds(left)}</div>
        <p>{copy.rules}</p>
        <p>{stakes ? copy.stakedTerms(stakes.amount) : copy.terms}</p>
        <small>{stakes ? copy.stakedDemo(stakes.network) : copy.unlocked}</small>
        <WatchInvite />
        {locked ? <kbd>{copy.escape}</kbd> :
          <button data-testid="cancel" onClick={() => game.leave()}>{copy.cancel}</button>}
      </div>
    </main>
  )
}

export function DuelResult({ game, duel, replay }: { game: Game; duel: DuelState; replay: () => void }) {
  const results = useGame(s => s.results)
  const me = useGame(s => s.me)
  const { winner, reason, funds, stake } = duel
  const timeout = reason === 'timeout'
  // A search can expire before the room creates the first stake.
  const configured = useGame(s => s.stakes)
  const terms = stake ?? (timeout ? configured : null)
  const title = timeout ? copy.timeout : reason === 'disconnect' ? copy.disconnected : reason === 'unstaked' ? copy.unstaked :
    winner === null ? copy.draw : winner === me ? TEXT.youWin : copy.defeat
  const detail = timeout ? (terms ? copy.noStake : copy.intact) : funds?.status === 'refunded' ? copy.refund :
    funds?.status === 'paid' ? copy.paid : copy.unconfirmed
  return (
    <main className="duel-screen" data-testid="duel-end">
      <section className="duel-box">
        <strong>{terms ? copy.staked(terms.amount, terms.network) : copy.title}</strong>
        <h2>{title}</h2>
        {(reason === 'score' || reason === 'time') && <small>{copy[reason]}</small>}
        {!timeout && reason !== 'unstaked' && <div className="duel-scores">
          {results?.map(row => (
            <div key={row.id} className={row.id === winner ? 'won' : ''}>
              <b>{row.kills}</b>
              <span>{row.id === me ? TEXT.you : row.name}</span>
              <strong>{funds?.balances[row.id] != null && copy.balance(funds.balances[row.id])}</strong>
            </div>
          ))}
        </div>}
        {stake ? <Payout stake={stake} /> : <>
          <p role="status" data-testid="settlement">{detail}</p>
          <small>{terms ? copy.stakedDemo(terms.network) : copy.demo}</small>
        </>}
        <div className="duel-actions">
          <button data-testid="lobby" onClick={() => game.leave()}>{TEXT.lobby}</button>
          <button className="primary" data-testid="rematch" onClick={() => { game.leave(); replay() }}>{copy.replay}</button>
        </div>
      </section>
    </main>
  )
}

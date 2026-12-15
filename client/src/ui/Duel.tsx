import { NETWORK, txLink, type DuelStake, type DuelState, type StakeSeat } from '@killpot/shared'
import type { Game } from '../game/game.ts'
import { DuelBalance } from '../wallet/index.tsx'
import { useGame } from '../game/store.ts'
import { TEXT } from './text.ts'
import './duel.css'

const copy = TEXT.duel

const solanaTx = (sig: string, network: DuelStake['network']) =>
  `https://explorer.solana.com/tx/${sig}${network === 'devnet' ? '?cluster=devnet' : ''}`

/** Where a stake or payout transaction can be seen: Solana Explorer, or KUB Scan for KUB stakes. */
const stakeTx = (tx: string, stake: Pick<DuelStake, 'chain' | 'network' | 'kub'>) =>
  stake.chain === 'kub' && stake.kub ? `${stake.kub.explorer}/tx/${tx}` : solanaTx(tx, stake.network)

/** Opens this page inside the Phantom app (phones have no wallet in the normal browser). */
const phantomLink = () =>
  `https://phantom.app/ul/browse/${encodeURIComponent(location.href)}?ref=${encodeURIComponent(location.origin)}`

export function DuelEntry({ disabled, onPlay }: { disabled: boolean; onPlay: () => void }) {
  const stakes = useGame(s => s.stakes)
  return (
    <button className="duel-entry" data-testid="duel" disabled={disabled} onClick={onPlay}>
      <strong>{stakes ? copy.staked(stakes.amount, stakes.network) : copy.title}</strong>
      <span>{stakes ? copy.stakedTerms(stakes.amount) : copy.terms}</span>
    </button>
  )
}

function SeatLine({ label, seat, stake }: { label: string; seat?: StakeSeat; stake: DuelStake }) {
  return (
    <div className={seat?.status === 'in' ? 'won' : ''}>
      <span>{label}</span>
      <strong data-testid={`seat-${label}`}>{seat ? (stake.chain === 'kub' && seat.status === 'signing' ? copy.seat.sending : copy.seat[seat.status]) : '···'}</strong>
      {seat?.tx && <a href={stakeTx(seat.tx, stake)} target="_blank" rel="noreferrer">{copy.stakeTx}</a>}
    </div>
  )
}

/** Staked duels: both players are in; each approves their stake in Phantom (Solana) or stakes from their duel balance
 *  with no wallet pop-up (KUB), then the match starts. */
export function Staking({ game, duel }: { game: Game; duel: DuelState }) {
  const me = useGame(s => s.me)
  const left = useGame(s => s.left)
  const staking = useGame(s => s.staking)
  const stake = duel.stake!
  const mine = stake.seats.find(x => x.id === me)
  const rival = stake.seats.find(x => x.id !== me)
  const done = mine?.status === 'in'
  const canStake = !!mine && !done && mine.status !== 'sending' && !staking.busy
  const kub = stake.chain === 'kub' && stake.kub ? stake.kub : null
  return (
    <main className="duel-screen" data-testid="staking">
      <div className="duel-box">
        <strong>{copy.staked(stake.amount, stake.network)}</strong>
        <h2 role="status">{done ? copy.rivalStaking : copy.stakeNow(stake.amount)}</h2>
        <div className="search-clock">{copy.seconds(left)}</div>
        <div className="duel-scores stake-seats">
          <SeatLine label={TEXT.you} seat={mine} stake={stake} />
          <SeatLine label={copy.rival} seat={rival} stake={stake} />
        </div>
        {kub && !done && (
          <DuelBalance info={kub} amount={stake.amount} staking={!canStake}
            onStake={(box, sign) => game.stakeFromBox(box, sign)} />
        )}
        {!kub && !done && (
          <button className="primary" data-testid="stake" disabled={!canStake} onClick={() => game.stake()}>
            {staking.busy ? copy.seat.signing : copy.stakeButton(stake.amount)}
          </button>
        )}
        {staking.error && <p role="alert" data-testid="stake-error">{staking.error}</p>}
        {!kub && staking.noWallet && <>
          <p role="alert">{copy.noWallet}</p>
          <a className="button primary" href={phantomLink()}>{copy.openPhantom}</a>
        </>}
        <p>{copy.stakedTerms(stake.amount)}. {copy.rules}.</p>
        <small>{kub ? `${copy.box.feePaid} ${copy.box.rules}` : `${copy.feePaid} ${copy.stakeRules}`}</small>
        <small>{copy.stakedDemo(stake.network, stake.chain)}</small>
        <button data-testid="cancel" onClick={() => game.leave()}>{copy.leaveStaking}</button>
      </div>
    </main>
  )
}

function Payout({ stake }: { stake: DuelStake }) {
  const kub = stake.chain === 'kub' && stake.kub ? stake.kub : null
  const t = kub ? copy.box : copy
  const text = stake.status === 'paid' ? t.paidOut(stake.amount) : stake.status === 'refunded' ? t.refundedOut :
    stake.status === 'failed' ? t.payoutFailed : t.paying
  return <>
    <p role="status" data-testid="settlement">{text}</p>
    <div className="duel-actions">
      {stake.payoutTx && <a href={stakeTx(stake.payoutTx, stake)} target="_blank" rel="noreferrer" data-testid="payout-tx">{kub ? copy.box.payoutTx : copy.solanaTx}</a>}
      {stake.kubTx && <a href={txLink(NETWORK, stake.kubTx)} target="_blank" rel="noreferrer" data-testid="kub-tx">{copy.kubRecord}</a>}
    </div>
    {kub && (stake.status === 'paid' || stake.status === 'refunded') && <DuelBalance info={kub} amount={stake.amount} />}
    <small>{copy.stakedDemo(stake.network, stake.chain)}</small>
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
        <small>{stakes ? copy.stakedDemo(stakes.network, stakes.chain) : copy.unlocked}</small>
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
          <small>{terms ? copy.stakedDemo(terms.network, terms.chain) : copy.demo}</small>
        </>}
        <div className="duel-actions">
          <button data-testid="lobby" onClick={() => game.leave()}>{TEXT.lobby}</button>
          <button className="primary" data-testid="rematch" onClick={() => { game.leave(); replay() }}>{copy.replay}</button>
        </div>
      </section>
    </main>
  )
}

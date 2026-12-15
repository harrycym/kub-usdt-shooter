// The mouse is free: a click gives it back to the game.
import { useId, useRef } from 'react'
import { ADDRESSES, NETWORK } from '@killpot/shared'
import type { Game } from '../game/game.ts'
import { getState, useGame } from '../game/store.ts'
import { ConnectWallet, EnterMatch } from '../wallet/index.tsx'
import { Keys } from './App.tsx'
import { TEXT } from './text.ts'

export function Pause({ game, onResume }: { game: Game; onResume?: () => void }) {
  const duel = useGame(s => s.duel)
  const guests = useGame(s => s.room.startsWith('trio-') ? s.players.length : 0)
  const waiting = guests > 0 && guests < 3
  const resume = onResume ?? (() => game.resume())
  return (
    <section className="pause" onClick={(e) => { if (e.target === e.currentTarget) resume() }}>
      <div className="console">
        <div className="kicker"><i className="bars" />{duel ? (duel.stake ? TEXT.duel.staked(duel.stake.amount, duel.stake.network) : TEXT.duel.title) : guests ? TEXT.trio.title : TEXT.free}</div>
        <h2>{TEXT.matchMenu}</h2>
        <small>{waiting ? TEXT.trio.wait + ' · ' + TEXT.trio.count(guests) : TEXT.live}</small>
        <Settings game={game} />
        {!onResume && <Keys />}
        {duel ? <p>{duel.stake ? TEXT.duel.exitStaked : TEXT.duel.exit}</p> : !guests && <Wallet game={game} />}
        <div className="menu-actions">
          <LeaveButton game={game} />
          <button className="primary" data-testid="resume" onClick={resume}>{TEXT.resume}</button>
        </div>
      </div>
    </section>
  )
}

// Only live matches need confirmation. Keep the first action safe for a held key or a second tap.
export function LeaveButton({ game, label = TEXT.leave }: { game: Game; label?: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const message = useId()
  const duel = useGame(s => s.duel)
  const trio = useGame(s => s.room.startsWith('trio-'))
  return <>
    <button aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>{label}</button>
    <dialog className="exit-check" ref={dialog} aria-labelledby={title} aria-describedby={message}
      onKeyDown={e => {
        e.stopPropagation()
        if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault()
      }}>
      <h2 id={title}>{TEXT.exit.title}</h2>
      <p id={message}>{duel ? (duel.stake ? TEXT.duel.exitStaked : TEXT.duel.exit) : trio ? TEXT.exit.trio : TEXT.exit.arena}</p>
      <div className="menu-actions">
        <button className="primary" data-testid="stay" onClick={() => dialog.current?.close()}>{TEXT.exit.stay}</button>
        <button className="confirm-exit" data-testid="confirm-leave" onClick={() => game.leave()}>{TEXT.exit.confirm}</button>
      </div>
    </dialog>
  </>
}

export function Wallet({ game }: { game: Game }) {
  const ticket = useGame((s) => s.ticket)
  const linked = useGame(s => s.players.find(p => p.id === s.me)?.address)
  return <div className="wallet"><ConnectWallet />
    {linked ? <small>{TEXT.wallet} · Arena entry confirmed</small> :
      ADDRESSES[NETWORK].arena && ticket && <EnterMatch ticket={ticket} onEntered={() => {
        if (getState().ticket === ticket) game.entered()
      }} />}</div>
}

export function Settings({ game }: { game: Game }) {
  const third = useGame(s => s.thirdPerson)
  const muted = useGame((s) => s.muted)
  const sensitivity = useGame((s) => s.sensitivity)
  return (
    <div className="settings">
      <button data-testid="camera-setting" onClick={() => game.set('thirdPerson', !third)}>
        {third ? TEXT.view.toFirst : TEXT.view.toThird}
      </button>
      <label><input type="checkbox" checked={muted} onChange={(e) => game.set('muted', e.target.checked)} />{TEXT.settings.muted}</label>
      <label>{TEXT.settings.sensitivity}
        <input type="range" min="0.3" max="2.5" step="0.1" value={sensitivity} onChange={(e) => game.set('sensitivity', Number(e.target.value))} />
      </label>
    </div>
  )
}

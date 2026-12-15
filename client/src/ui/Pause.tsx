// The mouse is free: a click gives it back to the game.
import { ADDRESSES, NETWORK } from '@killpot/shared'
import type { Game } from '../game/game.ts'
import { useGame } from '../game/store.ts'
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
        <div className="kicker"><i className="bars" />{duel ? TEXT.duel.title : guests ? TEXT.trio.title : TEXT.free}</div>
        <h2>{TEXT.matchMenu}</h2>
        <small>{waiting ? TEXT.trio.wait + ' · ' + TEXT.trio.count(guests) : TEXT.live}</small>
        <Settings game={game} />
        {!onResume && <Keys />}
        {duel ? <p>{TEXT.duel.exit}</p> : !guests && <Wallet game={game} />}
        <div className="menu-actions">
          <button onClick={() => game.leave()}>{TEXT.leave}</button>
          <button className="primary" data-testid="resume" onClick={resume}>{TEXT.resume}</button>
        </div>
      </div>
    </section>
  )
}

export function Wallet({ game }: { game: Game }) {
  const ticket = useGame((s) => s.ticket)
  return <div className="wallet"><ConnectWallet />
    {ADDRESSES[NETWORK].arena && <EnterMatch ticket={ticket} onEntered={() => game.entered()} />}</div>
}

export function Settings({ game }: { game: Game }) {
  const { autoFire, muted, sensitivity, touch } = {
    autoFire: useGame((s) => s.autoFire), muted: useGame((s) => s.muted),
    sensitivity: useGame((s) => s.sensitivity), touch: useGame((s) => s.touch),
  }
  return (
    <div className="settings">
      {touch && <label><input type="checkbox" checked={autoFire} onChange={(e) => game.set('autoFire', e.target.checked)} />{TEXT.settings.autoFire}</label>}
      <label><input type="checkbox" checked={muted} onChange={(e) => game.set('muted', e.target.checked)} />{TEXT.settings.muted}</label>
      <label>{TEXT.settings.sensitivity}
        <input type="range" min="0.3" max="2.5" step="0.1" value={sensitivity} onChange={(e) => game.set('sensitivity', Number(e.target.value))} />
      </label>
    </div>
  )
}

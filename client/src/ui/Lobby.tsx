import { useCallback, useEffect, useRef, useState } from 'react'
import { CHARACTERS, SKINS, type CharacterId } from '@killpot/shared'
import type { Game } from '../game/game.ts'
import { useGame } from '../game/store.ts'
import { ConnectWallet } from '../wallet/index.tsx'
import { Keys } from './App.tsx'
import { DuelEntry } from './Duel.tsx'
import { Preview } from './Preview.tsx'
import { TEXT } from './text.ts'
import './lobby.css'

export type Pilot = { name: string; character: CharacterId; skin: number }

export function savedPilot(): Pilot {
  const saved = localStorage.getItem('killpot.character') as CharacterId
  return {
    character: CHARACTERS.includes(saved) ? saved : 'human',
    name: localStorage.getItem('killpot.name') || TEXT.pilot(Math.floor(100 + Math.random() * 900)),
    skin: Number(localStorage.getItem('killpot.skin')) || 0,
  }
}

export function Brand() {
  return <h1 className="wordmark">
    <svg aria-hidden="true" viewBox="0 0 42 36">
      <path d="M7 2h10l-6 32H1zm14 0h9l-11 13zm14 0h7L26 18l10 16H24l-9-15z" />
    </svg>
    {TEXT.title}
  </h1>
}

export function WalletPanel({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} className="wallet-panel" aria-labelledby="wallet-title" onCancel={close}
      onClick={e => { if (e.target === e.currentTarget) close() }}>
      <section>
        <h2 id="wallet-title">{TEXT.wallet}</h2>
        <p>{TEXT.walletHelp}</p>
        <ConnectWallet />
        <button onClick={close}>{TEXT.close}</button>
      </section>
    </dialog>
  )
}

type LobbyProps = {
  game: Game | null
  dropped: boolean
  play: (simulation: boolean) => void
  pilot: Pilot
  edit: (change: Partial<Pilot>) => void
  connected: boolean
}

export function Lobby({ game, dropped, play, pilot, edit, connected }: LobbyProps) {
  const status = useGame(s => s.status)
  const touch = useGame(s => s.touch)
  const [wallet, setWallet] = useState(false)
  const [photos, setPhotos] = useState<Record<string, string>>({})
  const snapshot = useCallback((id: string, src: string) => setPhotos(old => ({ ...old, [id]: src })), [])
  const busy = !game || status === 'connecting' || status === 'lost'
  const note = dropped ? TEXT.duel.dropped : { lost: TEXT.lost, away: TEXT.away, error: TEXT.error }[status as string]
  const { name, character, skin } = pilot
  const selected = SKINS.find(s => s.id === skin)
  return (
    <main className="lobby">
      <header className="mast">
        <Brand />
        <span className="kicker">{TEXT.menuLobby}</span>
        <button className="wallet-toggle" data-testid="wallet" onClick={() => setWallet(true)}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 7H5a2 2 0 0 1 0-4h13v4M3 5v14a2 2 0 0 0 2 2h15v-5m0-5V7m1 4h-5v5h5z"/></svg>
          {connected ? TEXT.connected : TEXT.connect}
        </button>
      </header>
      <div className="bay">
        <section className="loadout">
          <label className="nameplate">
            <span className="kicker">{TEXT.callsign}</span>
            <input value={name} data-testid="name" autoComplete="off" spellCheck={false} maxLength={14}
              placeholder={TEXT.nameHint} onChange={e => edit({ name: e.target.value })} />
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15 16 3l5 5L9 20l-6 1zM13 6l5 5"/></svg>
          </label>
          <div className="roster">
            <div className="kicker">{TEXT.character}<span>{String(CHARACTERS.indexOf(character) + 1).padStart(2, '0')} / 05</span></div>
            <h2 aria-live="polite">{TEXT.characters[character]}</h2>
            <div className="portraits">
              {CHARACTERS.map((id, i) => (
                <button key={id} data-testid={id} aria-label={TEXT.characters[id]} title={TEXT.characters[id]}
                  aria-pressed={id === character} onClick={() => edit({ character: id })}>
                  {photos[id] ? <img src={photos[id]} alt="" /> : <span>{i + 1}</span>}
                </button>
              ))}
            </div>
          </div>
          <div className="gear">
            {photos[skin] && <img src={photos[skin]} alt="" />}
            <span><span className="kicker">{TEXT.gear}</span><b>{selected?.name ?? TEXT.defaultSkin}</b></span>
          </div>
        </section>
        <section className="stage">
          {game && <Preview character={character} skin={skin} market={false} snapshot={snapshot} />}
          <div className="stage-hint"><i />{TEXT.turn}<i /></div>
        </section>
        <section className="modes">
          <div className="kicker"><i className="bars" />{TEXT.free}<span>{TEXT.duration}</span></div>
          <h2>{TEXT.arenaName}</h2>
          <p>{TEXT.pitch}</p>
          <button className="launch primary" disabled={busy} data-testid="start" onClick={() => play(false)}>
            {!game ? TEXT.loading : busy ? TEXT.connecting : TEXT.start}<i aria-hidden="true" />
          </button>
          <small>{TEXT.guest}</small>
          <DuelEntry disabled={busy} onPlay={() => play(true)} />
          <small>{TEXT.duel.demo}</small>
          {note && <p className="note" role="status">{note}</p>}
        </section>
      </div>
      <footer>{!touch && <Keys />}<small>{TEXT.arena}</small></footer>
      {wallet && <WalletPanel close={() => setWallet(false)} />}
    </main>
  )
}

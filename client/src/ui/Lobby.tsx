import { useCallback, useEffect, useRef, useState } from 'react'
import { CHARACTERS, CHARACTER_PROFILE, PROFILES, SKINS, type CharacterId, type ProfileId } from '@killpot/shared'
import type { Game } from '../game/game.ts'
import { useMode } from '../game/modes.ts'
import { useGame } from '../game/store.ts'
import { ConnectWallet, DuelBalance } from '../wallet/index.tsx'
import { Keys } from './App.tsx'
import { DuelEntry } from './Duel.tsx'
import { SkinDetails, SkinList } from './Market.tsx'
import { Preview } from './Preview.tsx'
import { TEXT } from './text.ts'
import { useLobbyMusic } from './lobbyMusic.ts'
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
  const stakes = useGame(s => s.stakes)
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
        <p>{stakes?.chain === 'kub' ? TEXT.walletHelpStaked : stakes ? TEXT.walletHelpSolana : TEXT.walletHelp}</p>
        <ConnectWallet />
        {stakes?.chain === 'kub' && stakes.kub && <>
          <h3>{TEXT.duel.box.title}</h3>
          <p>{TEXT.duel.box.help}</p>
          <DuelBalance info={stakes.kub} amount={stakes.amount} />
        </>}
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

const profiles = Object.keys(PROFILES) as ProfileId[]

function ProfileComparison({ character, edit }: Pick<LobbyProps, 'edit'> & Pick<Pilot, 'character'>) {
  const selected = CHARACTER_PROFILE[character]
  const stats = PROFILES[selected]
  const label = TEXT.profiles
  return (
    <div className="profile-comparison" role="group" aria-label={label.compare}>
      <div className="profile-options">
        {profiles.map(id => {
          const { health, speedPct } = PROFILES[id]
          const active = id === selected
          const pick = active ? character : CHARACTERS.find(c => CHARACTER_PROFILE[c] === id)!
          return (
            <button key={id} data-testid={`profile-${id}`} aria-pressed={active}
              title={TEXT.characters[pick]} onClick={() => edit({ character: pick })}>
              <strong>{label[id]}</strong>
              <b>{health} {label.health}</b>
              <span>{speedPct}% {label.speed}</span>
            </button>
          )
        })}
      </div>
      <div className="profile-detail" aria-live="polite" aria-atomic="true">
        <span>{label.walk} <b>{stats.walk.toFixed(1)}</b> {label.unit}</span>
        <span>{label.sprint} <b>{stats.run.toFixed(1)}</b> {label.unit}</span>
      </div>
    </div>
  )
}

export function Lobby({ game, dropped, play, pilot, edit, connected }: LobbyProps) {
  const { mode, invalid: invalidInvite, selectMode } = useMode()
  const trio = mode === 'trio'
  const status = useGame(s => s.status)
  const touch = useGame(s => s.touch)
  const stakes = useGame(s => s.stakes)
  const [product, setProduct] = useState<number | null>(null)
  const [wallet, setWallet] = useState(false)
  const [photos, setPhotos] = useState<Record<string, string>>({})
  const snapshot = useCallback((id: string, src: string) => setPhotos(old => ({ ...old, [id]: src })), [])
  const busy = !game || status === 'connecting' || status === 'lost'
  const note = dropped ? TEXT.duel.dropped :
    { full: TEXT.trio.full, lost: TEXT.lost, away: TEXT.away, error: TEXT.error }[status as string]
  const { name, character, skin } = pilot
  const market = product !== null
  useLobbyMusic(!market && !wallet && status !== 'connecting' && status !== 'lost')
  const close = () => setProduct(null)
  const equip = (id: number) => {
    edit({ skin: id })
    localStorage.setItem('killpot.skin', String(id))
  }
  const selected = SKINS.find(s => s.id === skin)
  return (
    <main className="lobby">
      <header className="mast">
        <Brand />
        {trio ? <button className="public-lobby" disabled={busy} onClick={() => selectMode('arena')}>
          {TEXT.trio.publicLobby}
        </button> : <>
          <nav>
            <button aria-pressed={!market} onClick={close}>{TEXT.menuLobby}</button>
            <button aria-pressed={market} data-testid="market" onClick={() => setProduct(skin)}>{TEXT.shop.tab}</button>
          </nav>
          <button className="wallet-toggle" data-testid="wallet" onClick={() => setWallet(true)}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 7H5a2 2 0 0 1 0-4h13v4M3 5v14a2 2 0 0 0 2 2h15v-5m0-5V7m1 4h-5v5h5z"/></svg>
            {connected ? TEXT.connected : TEXT.connect}
          </button>
        </>}
      </header>
      <div className={market ? 'bay market' : 'bay'}>
        {market ? <SkinList skin={product} equipped={skin} photos={photos} select={setProduct} /> :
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
                <button key={id} data-testid={id} aria-label={TEXT.characters[id]}
                  title={`${TEXT.characters[id]} · ${TEXT.profiles[CHARACTER_PROFILE[id]]}`}
                  aria-pressed={id === character} onClick={() => edit({ character: id })}>
                  {photos[id] ? <img src={photos[id]} alt="" /> : <span>{i + 1}</span>}
                </button>
              ))}
            </div>
            <ProfileComparison character={character} edit={edit} />
          </div>
          {trio ? <div className="gear">
            {photos[0] && <img src={photos[0]} alt="" />}
            <b>{TEXT.defaultSkin}</b>
          </div> : <button className="gear" data-testid="loadout" onClick={() => setProduct(skin)}>
            {photos[skin] && <img src={photos[skin]} alt="" />}
            <span><span className="kicker">{TEXT.shop.tab}</span><b>{selected?.name ?? TEXT.defaultSkin}</b></span>
          </button>}
        </section>}
        <section className="stage">
          {game && <Preview character={character} skin={product ?? skin} market={market} snapshot={snapshot} />}
          <div className="stage-hint"><i />{TEXT.turn}<i /></div>
        </section>
        {market ? <SkinDetails skin={product} equipped={skin} equip={equip} wallet={() => setWallet(true)} close={close} /> :
        <section className="modes">
          <div className="kicker"><i className="bars" />{trio ? TEXT.trio.guests : TEXT.free}<span>{TEXT.duration}</span></div>
          <h2>{trio ? TEXT.trio.title : TEXT.arenaName}</h2>
          {invalidInvite ? <p className="note" role="alert">{TEXT.trio.invalid}</p> :
            <p>{trio ? TEXT.trio.pitch : TEXT.pitch}</p>}
          <button className="launch primary" disabled={busy || invalidInvite} data-testid="start" onClick={() => play(mode === 'duel')}>
            {!game ? TEXT.loading : busy ? TEXT.connecting : TEXT.start}<i aria-hidden="true" />
          </button>
          {trio && <small className="guest"><span>{TEXT.trio.rules}</span> <span>{TEXT.noValue}</span></small>}
          {!trio && <>
            <DuelEntry disabled={busy} onPlay={() => play(true)} />
            {stakes && <small>{TEXT.duel.stakedDemo(stakes.network, stakes.chain)}</small>}
            {stakes?.chain === 'kub' && <button className="duel-balance-open" data-testid="duel-balance-open" onClick={() => setWallet(true)}>{TEXT.duel.box.title}</button>}
          </>}
          {note && <p className="note" role="status">{note}</p>}
        </section>}
      </div>
      <footer>{!touch && !market && <Keys />}<small>{TEXT.arena}</small></footer>
      {wallet && <WalletPanel close={() => setWallet(false)} />}
    </main>
  )
}

// The watch screen: big names, health, score and kills over the 3D, made to read from the back of a room.
// No touch controls: a tap switches the player the camera follows.
import { useEffect, useRef, useState } from 'react'
import { COLORS, NETWORK, profileFor, txLink, type DuelStake, type MapId, type PlayerInfo } from '@killpot/shared'
import { TEXT } from '../ui/text.ts'
import { Qr, shortLink } from '../ui/Qr.tsx'
import { getWatch, setWatch, useWatch, watchLink } from './store.ts'
import type { Watcher } from './watcher.ts'
import '../ui/ui.css'
import './watch.css'

const copy = TEXT.watch
const color = (index: number) => `#${(COLORS[index] ?? COLORS[0]).toString(16).padStart(6, '0')}`
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const solanaTx = (sig: string, network: DuelStake['network']) =>
  `https://explorer.solana.com/tx/${sig}${network === 'devnet' ? '?cluster=devnet' : ''}`
/** The game itself, on the arena of the duel on screen so whoever scans it can pick 1v1 and meet the waiting player. */
const home = (map: MapId = 'foundry') => new URL(map === 'foundry' ? '/' : '/?map=' + map, location.href).href
const touch = matchMedia('(pointer: coarse)').matches

export function WatchApp({ watcher }: { watcher: Watcher | null }) {
  const status = useWatch((s) => s.status)
  const clean = useWatch((s) => s.clean)
  const phase = useWatch((s) => s.duel?.phase)
  const still = useStill()
  useKeys(watcher)
  const on = status === 'live' || status === 'ended'
  const tap = (e: React.PointerEvent) => {
    watcher?.unlock()
    if (e.target === e.currentTarget && on && phase === 'playing') watcher?.swap()
  }
  return (
    <main className={`watch${clean ? ' clean' : ''}${still && !touch ? ' still' : ''}`} data-testid="watch" onPointerDown={tap}>
      {!on ? <Idle watcher={watcher} /> : <>
        <Scoreboard />
        <Feed />
        {phase !== 'finished' && <Banner />}
        {(phase === 'waiting' || phase === 'staking') && <Stage />}
        {phase === 'finished' && <Result />}
      </>}
      {!on && <Badge />}
      {watcher && on && <Controls watcher={watcher} />}
      {on && <PhoneLink />}
    </main>
  )
}

/** True when the mouse has not moved for a few seconds: the buttons fade out, for a clean big screen. */
function useStill(): boolean {
  const [still, setStill] = useState(false)
  useEffect(() => {
    let timer = 0
    const moved = () => {
      setStill(false)
      clearTimeout(timer)
      timer = window.setTimeout(() => setStill(true), 3000)
    }
    moved()
    addEventListener('pointermove', moved)
    addEventListener('keydown', moved)
    return () => { clearTimeout(timer); removeEventListener('pointermove', moved); removeEventListener('keydown', moved) }
  }, [])
  return still
}

function fullScreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen?.()
  else void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {})
}

function useKeys(watcher: Watcher | null): void {
  useEffect(() => {
    if (!watcher) return
    const press = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return
      watcher.unlock()
      const { players, muted, clean } = getWatch()
      const key = e.key.toLowerCase()
      if (key === '1' || key === '2') {
        const p = players[Number(key) - 1]
        if (p) watcher.setShot('follow', p.id)
      } else if (key === '3' || key === 'o') watcher.setShot('overview')
      else if (key === 'a') watcher.setShot('auto')
      else if (key === 'tab') { e.preventDefault(); watcher.swap() }
      else if (key === 'f') fullScreen()
      else if (key === 'h') setWatch({ clean: !clean })
      else if (key === 'm') watcher.setMuted(!muted)
    }
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  }, [watcher])
}

/** The name of the game, top left, while nothing is on. During a duel the scoreboard says the rest. */
function Badge() {
  return <div className="watch-badge"><strong>{TEXT.title}</strong></div>
}

function Viewers() {
  const viewers = useWatch((s) => s.viewers)
  if (viewers < 1) return null
  return (
    <span className="viewers" data-testid="viewers">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" /><circle cx="12" cy="12" r="3" /></svg>
      {copy.viewers(viewers)}
    </span>
  )
}

function Side({ p, right }: { p?: PlayerInfo; right?: boolean }) {
  const health = useWatch((s) => (p ? s.health[p.id] ?? 0 : 0))
  const followed = useWatch((s) => p !== undefined && s.shot !== 'overview' && s.follow === p.id)
  if (!p) return <div className={`side empty${right ? ' right' : ''}`}><b>···</b></div>
  const max = profileFor(p.character).health
  return (
    <div className={`side${right ? ' right' : ''}${followed ? ' followed' : ''}`} style={{ '--c': color(p.color) } as React.CSSProperties}
      data-testid={`side-${right ? 'b' : 'a'}`}>
      <b className="name">{p.name}</b>
      <span className={`bar${health <= 40 ? ' low' : ''}`} role="meter" aria-label={`${p.name} ${TEXT.health}`}
        aria-valuemin={0} aria-valuemax={max} aria-valuenow={health}>
        <i style={{ width: `${Math.max(0, Math.min(100, (health * 100) / max))}%` }} />
        <small>{health}</small>
      </span>
    </div>
  )
}

function Scoreboard() {
  const players = useWatch((s) => s.players)
  const left = useWatch((s) => s.left)
  const duel = useWatch((s) => s.duel)
  const live = useWatch((s) => s.status === 'live' && s.duel?.phase !== 'finished')
  const [a, b] = players
  const pot = duel?.stake ? copy.potStaked(duel.stake.amount, duel.stake.network) : copy.potSimulated
  return (
    <header className="board" data-testid="board">
      <div className="row">
        <Side p={a} />
        <div className="score" data-testid="score">
          <b>{a?.kills ?? 0}</b><i>:</i><b>{b?.kills ?? 0}</b>
        </div>
        <Side p={b} right />
      </div>
      <div className="under">
        {live && <b className="live" data-testid="live">{copy.live}</b>}
        <span className="clock">{duel?.phase === 'playing' ? clock(left) : copy.phase[duel?.phase ?? 'waiting']}</span>
        <span>{copy.firstTo}</span>
        <span className="pot">{pot}</span>
        <Viewers />
      </div>
    </header>
  )
}

function Feed() {
  const feed = useWatch((s) => s.feed)
  return (
    <ol className="watch-feed">
      {feed.map((f) => (
        <li key={f.key}>
          <span style={{ color: color(f.killer.color) }}>{f.killer.name}</span>
          <i className={f.head ? 'head' : ''} />
          <span style={{ color: color(f.victim.color) }}>{f.victim.name}</span>
        </li>
      ))}
    </ol>
  )
}

function Banner() {
  const banner = useWatch((s) => s.banner)
  const first = useRef(banner?.id)
  if (!banner || banner.id === first.current) return null
  return (
    <div key={banner.id} className="kill-banner" role="status">
      <b style={{ color: color(banner.killer.color) }}>{banner.killer.name}</b>
      <i />
      <b style={{ color: color(banner.victim.color) }}>{banner.victim.name}</b>
      {banner.head && <small>HEADSHOT</small>}
    </div>
  )
}

/** Before the round: one player waiting for a rival, or both staking. The audience can scan to join. */
function Stage() {
  const duel = useWatch((s) => s.duel)!
  const players = useWatch((s) => s.players)
  const left = useWatch((s) => s.left)
  const map = useWatch((s) => s.map)
  const stake = duel.stake
  return (
    <section className="stage-card" data-testid="stage">
      {duel.phase === 'waiting' ? <>
        <h2>{copy.waitingRival(players[0]?.name ?? '···')}</h2>
        <div className="scan">
          <Qr text={home(map)} label={copy.playScan} />
          <span><small>{copy.playScan}</small><b>{shortLink(home(map))}</b></span>
        </div>
      </> : stake && <>
        <h2>{copy.staking(stake.amount)}</h2>
        <div className="seats">
          {stake.seats.map((seat) => {
            const p = players.find((x) => x.id === seat.id)
            return <div key={seat.id} className={seat.status === 'in' ? 'in' : ''}>
              <b style={{ color: p ? color(p.color) : undefined }}>{p?.name ?? '···'}</b>
              <span>{TEXT.duel.seat[seat.status]}</span>
            </div>
          })}
        </div>
      </>}
      <small>{TEXT.duel.seconds(left)}</small>
    </section>
  )
}

function Result() {
  const duel = useWatch((s) => s.duel)!
  const players = useWatch((s) => s.players)
  const wanted = useWatch((s) => s.wanted)
  const { winner, reason, funds, stake } = duel
  const champ = players.find((p) => p.id === winner)
  const title = champ ? copy.wins(champ.name) : reason === 'score' || reason === 'time' ? copy.draw : copy.over
  const why = reason === 'disconnect' ? TEXT.duel.disconnected : reason === 'timeout' ? TEXT.duel.timeout :
    reason === 'unstaked' ? TEXT.duel.unstaked : reason ? TEXT.duel[reason] : ''
  const [a, b] = players
  return (
    <section className="result-card" data-testid="result" style={champ ? { '--c': color(champ.color) } as React.CSSProperties : undefined}>
      <small>{why}</small>
      <h2>{title}</h2>
      {a && b && <div className="final"><span>{a.name}</span><b>{a.kills} : {b.kills}</b><span>{b.name}</span></div>}
      {stake ? <StakeResult stake={stake} /> :
        <p>{funds?.status === 'paid' ? TEXT.duel.paid : funds?.status === 'refunded' ? TEXT.duel.refund : TEXT.duel.demo}</p>}
      {!wanted && <small>{copy.nextDuel}</small>}
    </section>
  )
}

function StakeResult({ stake }: { stake: DuelStake }) {
  const text = stake.status === 'paid' ? TEXT.duel.paidOut(stake.amount) : stake.status === 'refunded' ? TEXT.duel.refundedOut :
    stake.status === 'failed' ? TEXT.duel.payoutFailed : TEXT.duel.paying
  return <>
    <p data-testid="settlement">{text}</p>
    <div className="links">
      {stake.payoutTx && <a href={solanaTx(stake.payoutTx, stake.network)} target="_blank" rel="noreferrer">{TEXT.duel.solanaTx}</a>}
      {stake.kubTx && <a href={txLink(NETWORK, stake.kubTx)} target="_blank" rel="noreferrer" data-testid="kub-tx">{TEXT.duel.kubRecord}</a>}
    </div>
    <small>{TEXT.duel.stakedDemo(stake.network)}</small>
  </>
}

/** Nothing on: says so, lists what is live and invites the room to play. */
function Idle({ watcher }: { watcher: Watcher | null }) {
  const status = useWatch((s) => s.status)
  const wanted = useWatch((s) => s.wanted)
  const map = useWatch((s) => s.map)
  const duels = useWatch((s) => s.duels)
  const loading = !watcher
  const text = loading ? copy.loading : status === 'connecting' ? copy.connecting : status === 'full' ? copy.full :
    wanted ? copy.lookingFor(wanted, map === 'foundry' ? '' : copy.arena[map]) : copy.looking
  const others = duels.filter((d) => d.room !== wanted || d.map !== map)
  return (
    <section className="idle" data-testid="idle">
      <h1>{copy.title}</h1>
      <h2 role="status">{text}</h2>
      {!loading && status !== 'connecting' && <p>{copy.lookingHelp}</p>}
      <div className="scan">
        <Qr text={home()} label={copy.playScan} />
        <span><small>{copy.playScan}</small><b>{shortLink(home())}</b></span>
      </div>
      {watcher && (others.length > 0 || wanted) && <div className="duel-list">
        {others.length > 0 && <small>{copy.liveDuels}</small>}
        {others.map((d) => (
          <button key={d.map + '/' + d.room} onClick={() => watcher.watch(d.room, d.map)}>
            <span>{d.players.map((p) => p.name).join(' vs ') || '···'}</span>
            <small>{copy.phase[d.phase]} · {copy.arena[d.map]}{d.players.length === 2 ? ` · ${d.players[0].kills} : ${d.players[1].kills}` : ''}</small>
          </button>
        ))}
        {wanted && <button onClick={() => watcher.watchAny()}>{copy.any}</button>}
      </div>}
    </section>
  )
}

function Controls({ watcher }: { watcher: Watcher }) {
  const players = useWatch((s) => s.players)
  const shot = useWatch((s) => s.shot)
  const follow = useWatch((s) => s.follow)
  const muted = useWatch((s) => s.muted)
  return (
    <nav className="shots" aria-label="Camera">
      <button aria-pressed={shot === 'auto'} data-testid="shot-auto" onClick={() => watcher.setShot('auto')}>{copy.auto}</button>
      {players.map((p) => (
        <button key={p.id} aria-pressed={shot === 'follow' && follow === p.id} data-testid={`shot-${p.id}`}
          style={{ '--c': color(p.color) } as React.CSSProperties} onClick={() => watcher.setShot('follow', p.id)}>{p.name}</button>
      ))}
      <button aria-pressed={shot === 'overview'} data-testid="shot-overview" onClick={() => watcher.setShot('overview')}>{copy.overview}</button>
      <span className="gap" />
      <button onClick={() => watcher.setMuted(!muted)}>{muted ? copy.soundOff : copy.soundOn}</button>
      <button onClick={fullScreen}>{copy.fullscreen}</button>
      {!touch && <dl className="keys">{copy.keys.map(([key, what]) => <div key={key}><dt>{key}</dt><dd>{what}</dd></div>)}</dl>}
      {touch && <small className="hint">{copy.swap}</small>}
    </nav>
  )
}

/** In a corner of the big screen: the code to watch the same duel on a phone. */
function PhoneLink() {
  const room = useWatch((s) => s.room)
  const map = useWatch((s) => s.map)
  if (!room) return null
  const url = watchLink(room, map)
  return (
    <aside className="phone-link" data-testid="phone-link">
      <Qr text={url} label={copy.phoneScan} />
      <span><small>{copy.phoneScan}</small><b>{shortLink(url)}</b></span>
    </aside>
  )
}

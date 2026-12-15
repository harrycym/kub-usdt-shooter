// What is on the screen while playing. Nothing that does not help to survive the next two seconds.
import { useRef } from 'react'
import { PANELS, NETWORK, profileFor, txLink, isKnife } from '@killpot/shared'
import { useGame, type FeedItem } from '../game/store.ts'
import { cssColor } from './App.tsx'
import { TEXT } from './text.ts'

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export function Hud() {
  const alive = useGame((s) => s.alive)
  const phase = useGame((s) => s.phase)
  const drydock = useGame(s => s.map === 'drydock')
  const tilt = useGame(s => s.map === 'tilt')
  return (
    <div className="hud" data-testid="hud">
      <Top />
      {drydock && phase === 'play' && <DockStatus />}
      {tilt && phase === 'play' && <TiltStatus />}
      <Feed />
      {alive && phase === 'play' && <><Crosshair /><Body /></>}
      <Hurt />
      <PlusOne />
      <KilledBy />
    </div>
  )
}

const es = navigator.language.startsWith('es') || new URLSearchParams(location.search).get('lang') === 'es'
const tiltLabels = es
  ? { star: 'Onda estelar', magnet: 'Imán activo', jump: 'Salta para empujar', multi: 'Multibola', kick: 'Bola en juego', hits: 'Dianas' }
  : { star: 'Star pulse', magnet: 'Magnet pull', jump: 'Jump to push', multi: 'Multiball', kick: 'Ball launched', hits: 'Bumpers' }

function DockStatus() {
  const count = useGame(s => s.broken)
  return <div className="tilt-status dock-status" data-testid="dock-status">
    {es ? 'Rotas' : 'Broken'} <strong key={count} data-testid="broken">{count} / {PANELS.length}</strong>
  </div>
}

function TiltStatus() {
  const lit = useGame(s => s.bumpers)
  const seconds = useGame(s => s.multiball)
  const action = useGame(s => s.pinAction)
  const kick = useGame(s => s.kick)
  const points = useGame(s => s.pinPoints)
  const star = useGame(s => s.onStar && s.alive)
  return <div className="tilt-status" data-testid="tilt-status" data-bonus={seconds > 0}>
    {action ? tiltLabels[action] : star ? <>★ {tiltLabels.jump}</> : seconds ? <>{tiltLabels.multi} {seconds}s ×3</> : <>
      {kick ? tiltLabels.kick : tiltLabels.hits}
      <span aria-label={lit + (es ? ' de 3' : ' of 3')}>{[1, 2, 3].map(i => <i key={i} data-lit={i <= lit} />)}</span>
    </>}
    {seconds > 0 && (action || star) && <span>{seconds}s ×3</span>}
    <strong key={points}>{points} PTS</strong>
  </div>
}

function Top() {
  const duel = useGame(s => s.duel)
  const rival = useGame(s => s.duel && s.players.find(p => p.id !== s.me))
  const guests = useGame(s => s.room.startsWith('trio-') ? s.players.length : 0)
  const waiting = guests > 0 && guests < 3
  const pot = useGame((s) => s.pot)
  const left = useGame((s) => s.left)
  const me = useGame((s) => s.players.find((p) => p.id === s.me))
  if (duel) return (
    <header className="top duel-top">
      <div><small>{TEXT.duel.scoreboard}</small><b>{me?.kills ?? 0} : {rival?.kills ?? 0}</b></div>
      <div className="pot"><small>{duel.stake ? TEXT.duel.stakedLive(duel.stake.amount) : TEXT.duel.live}</small><b>{clock(left)}</b></div>
      {duel.funds && <div><small>{TEXT.duel.goal}</small><b>{TEXT.duel.balance(duel.funds.pot)}</b></div>}
    </header>
  )
  return (
    <header className="top">
      <div className="chips"><small>{TEXT.columns.chips}</small><b data-testid="chips">{me?.chips ?? 0}</b></div>
      {waiting ? <div className="pot" role="status" data-testid="trio-count">
        <small>{TEXT.trio.wait}</small><b>{TEXT.trio.count(guests)}</b>
      </div> : <div className="pot"><small>{guests ? TEXT.trio.pot : TEXT.pot}</small><b data-testid="pot">{pot}</b></div>}
      <div className="time"><small>{TEXT.columns.kills} {me?.kills ?? 0}</small><b>{waiting ? TEXT.trio.warmup : clock(left)}</b></div>
    </header>
  )
}

function Feed() {
  const feed = useGame((s) => s.feed)
  return (
    <ol className="feed">
      {feed.map((f) => (
        <li key={f.key} className={f.mine ? 'mine' : ''}>
          <span style={{ color: cssColor(f.killer.color) }}>{f.killer.name}</span>
          <i className={f.head ? 'head' : ''} />
          <span style={{ color: cssColor(f.victim.color) }}>{f.victim.name}</span>
        </li>
      ))}
    </ol>
  )
}

function Crosshair() {
  const precise = useGame(s => s.crouched && !isKnife(s.players.find(p => p.id === s.me)?.weapon))
  const on = useGame((s) => s.onTarget)
  const hit = useGame((s) => s.hit)
  const previous = useRef(hit?.id)
  return (
    <div className={`cross${on ? ' on' : ''}${precise ? ' precise' : ''}`}>
      <i /><i /><i /><i />
      {hit && hit.id !== previous.current && <b key={hit.id} className={hit.killed ? 'finish' : hit.head ? 'head' : ''} />}
    </div>
  )
}

function Body() {
  const health = useGame((s) => s.health)
  const character = useGame(s => s.players.find(p => p.id === s.me)?.character ?? 'human')
  const maxHealth = profileFor(character).health
  const ammo = useGame((s) => s.ammo)
  const knife = useGame(s => isKnife(s.players.find(p => p.id === s.me)?.weapon))
  const reloading = useGame((s) => s.reloading)
  return (
    <>
      <div className={`health${health <= 40 ? ' low' : ''}`} data-testid="health">
        <b>{health}</b>
        <span role="meter" aria-label={TEXT.health} aria-valuemin={0} aria-valuemax={maxHealth} aria-valuenow={health}>
          <i style={{ width: `${Math.min(100, health * 100 / maxHealth)}%` }} />
        </span>
      </div>
      <div className={`ammo${!knife && ammo <= 6 ? ' low' : ''}`} data-testid="ammo">
        {knife ? <small>{ammo ? TEXT.slot.ready : TEXT.slot.charging}</small> : reloading ? <small>{TEXT.reloading}</small> : <b aria-label={TEXT.ammo}>{ammo}</b>}
      </div>
    </>
  )
}

function Hurt() {
  const hurt = useGame((s) => s.hurt)
  return <>{hurt.map((h) => <div key={h.id} className="hurt" style={{ rotate: `${h.angle}rad` }} />)}</>
}

function PlusOne() {
  const plus = useGame((s) => s.plusOne)
  const previous = useRef(plus?.id)
  return plus && plus.id !== previous.current && <div key={plus.id} className="plus"><b>{TEXT.plusOne}</b><small>{TEXT.kill} · {plus.name}</small></div>
}

function KilledBy() {
  const duel = useGame(s => s.duel)
  const by = useGame((s) => s.killedBy)
  const respawn = useGame((s) => s.respawn)
  if (!by) return null
  return (
    <section className="killed" role="status" data-testid="killed">
      <small>{TEXT.killedBy}</small>
      <b style={{ color: cssColor(by.killer.color) }}>{by.killer.name}</b>
      {!duel && <ChainLink kill={by} />}
      <small>{TEXT.back(respawn)}</small>
    </section>
  )
}

/** The proof of a kill: the link, or why there is none. */
export function ChainLink({ kill }: { kill: FeedItem }) {
  if (kill.hash) return <a href={txLink(NETWORK, kill.hash)} target="_blank" rel="noreferrer">{TEXT.onChain}</a>
  return <small>{kill.onChain ? TEXT.writing : TEXT.guestKill}</small>
}

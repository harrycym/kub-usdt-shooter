import { useEffect, useState } from 'react'
import {
  ARMOR_MAX, BOSS_INTERVAL, BOSS_NAME, CLEAR_POINTS, HEAL, PLATE, POWER, POWER_MAX, SIPHON, SIPHON_MAX,
  SQUAD_LIMIT, UPGRADES, hasBoss, nextBoss, price, waveGoal, type SurvivalCommand, type SurvivalState, type Survivor, type Upgrade,
} from '@killpot/shared'
import { Hud } from '../../ui/Hud.tsx'
import { Settings } from '../../ui/Pause.tsx'
import { DesktopControls } from '../../ui/DesktopControls.tsx'
import { TouchControls } from '../../ui/TouchControls.tsx'
import type { Game } from '../game.ts'
import { useGame } from '../store.ts'
import { useMode } from '../modes.ts'
import { Markers } from './Markers.tsx'
import { Warden } from './Warden.tsx'
import { SquadBoard } from './SquadBoard.tsx'
import './survival.css'

type Screen = { game: Game; run: SurvivalState; self: Survivor }
const digits = (n: number) => String(n).padStart(2, '0')
const icons = {
  power: 'M13 2 4 14h7l-1 8 10-13h-8l1-7Z',
  heal: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
  armor: 'M12 2 3 6v5q1 7 9 11 8-4 9-11V6Z M12 6v11',
  siphon: 'M12 2C7 9 5 11 5 15a7 7 0 0 0 14 0c0-4-2-6-7-13Z M9 15q0 3 3 3',
  boss: 'M2 5l6 4 4-6 4 6 6-4-2 12-8 5-8-5Z M7 13l3 1m7-1-3 1',
  squad: 'M12 2 2 8v8l10 6 10-6V8Z M6 14l6-5 6 5m-10 3 4-3 4 3',
  invite: 'M10 14q-4-3 0-7l3-3a5 5 0 0 1 7 7l-2 2M14 10q4 3 0 7l-3 3a5 5 0 0 1-7-7l2-2',
  go: 'M4 12h15m-6-7 7 7-7 7',
} as const

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg className="sv-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={icons[name]} /></svg>
}

function Invite() {
  const { invite } = useMode()
  const [copy, setCopy] = useState<'ready' | 'copied' | 'manual'>('ready')
  if (copy === 'manual') return <input readOnly aria-label="Copy invite" autoFocus value={invite} onFocus={e => e.target.select()} />
  return <button className="sv-copy" data-testid="sv-invite" onClick={async () => {
    try { await navigator.clipboard.writeText(invite); setCopy('copied') } catch { setCopy('manual') }
  }}><Icon name="invite" />{copy === 'copied' ? 'Link copied' : 'Invite friends'}</button>
}

function Team({ run, self }: Pick<Screen, 'run' | 'self'>) {
  const players = useGame(s => s.players)
  return <div className="sv-team">
    {run.team.map(p => <span key={p.id} data-ready={p.ready}>
      <i />{p.id === self.id ? 'You' : players.find(q => q.id === p.id)?.name}
      {p.ready ? ' ✓' : ''}
    </span>)}
  </div>
}

function shopOptions(s: Survivor): Record<Upgrade, [string, string, string]> {
  return {
    power: ['Overdrive', '+' + POWER + '% damage on all slots', 'Rank ' + s.power + '/' + POWER_MAX],
    armor: ['Armor', 'Block up to ' + PLATE + ' damage', s.armor + '/' + ARMOR_MAX],
    heal: ['Medkit', 'Recover up to ' + HEAL + ' HP', s.hp + '/' + s.maxHp],
    siphon: ['Siphon', '+' + SIPHON + ' HP on your kills', 'Rank ' + s.siphon + '/' + SIPHON_MAX],
  }
}

function Shop({ self, busy, buy }: { self: Survivor; busy: boolean; buy: (id: Upgrade) => void }) {
  const options = shopOptions(self)
  return <section className="sv-shop" aria-label="Upgrade station">
    {UPGRADES.map(id => {
      const cost = price(id, self)
      const [name, detail, status] = options[id]
      return <button key={id} data-testid={'sv-' + id} data-kind={id}
        disabled={cost === null || cost > self.points || self.ready || busy}
        onClick={() => buy(id)}>
        <Icon name={id} />
        <span><b>{name}</b><small>{detail}</small></span>
        <strong>{cost === null ? 'Full' : cost + ' PTS'}</strong>
        <em>{status}</em>
      </button>
    })}
  </section>
}

function Camp({ game, run, self }: Screen) {
  const locked = useGame(s => s.locked)
  const personal = useGame(s => s.players.find(p => p.id === s.me)?.kills ?? 0)
  const over = run.phase === 'over'
  const shop = run.phase === 'shop'
  const next = shop ? run.wave + 1 : 1
  const wave = digits(next)
  const goal = waveGoal(next, run.team.length)
  const boss = hasBoss(next)
  const ready = run.team.filter(p => p.ready).length
  // Buying and readying use the same revision. Wait for the server before taking the next click.
  const [sent, setSent] = useState<number>()
  const busy = sent === self.revision
  useEffect(() => {
    if (!busy) return
    const timer = window.setTimeout(() => setSent(undefined), 2500)
    return () => window.clearTimeout(timer)
  }, [busy, sent])
  function submit(action: SurvivalCommand['action']) {
    if (busy) return
    setSent(self.revision)
    game.survivalAction(action)
  }
  const [best, setBest] = useState(() => Number(localStorage.getItem('killpot.survival.best')) || 0)
  useEffect(() => {
    const cleared = shop ? run.wave : over ? run.wave - 1 : 0
    if (cleared > best) {
      localStorage.setItem('killpot.survival.best', String(cleared))
      setBest(cleared)
    }
  }, [run.wave, shop, over, best])

  return <div className="sv-backdrop" data-testid={'sv-' + run.phase}>
    <main className="sv-panel" data-stage={run.phase}>
      <header>
        <span><Icon name="squad" />Survival</span>
        <span>{run.team.length} / {SQUAD_LIMIT} players</span>
        {best > 0 && <span>Best {digits(best)}</span>}
      </header>
      <section className="sv-heading">
        <div>
          <div className="sv-eyebrow">{over ? 'Squad down' : shop ? 'Upgrade station' : 'Private room'}</div>
          <h1>{over ? 'Run over' : shop ? 'Wave ' + digits(run.wave) + ' clear' : 'Ready up'}</h1>
        </div>
        {shop ? <div className="sv-points" aria-live="polite"><b>{self.points}</b> PTS<small>+{CLEAR_POINTS} clear bonus</small></div> :
          <Icon name={over ? 'boss' : 'squad'} />}
      </section>
      {over ? <section className="sv-results">
        {[[run.wave - 1, 'Waves cleared'], [run.total, 'Squad kills'], [personal, 'Your kills'],
          [Math.floor((run.wave - 1) / BOSS_INTERVAL), 'Bosses beaten']].map(([n, label]) =>
          <div key={label}><b>{n}</b><small>{label}</small></div>)}
      </section> : shop ? <Shop self={self} busy={busy} buy={submit} /> :
        <div className="sv-brief">
          <p>Clear each wave to revive fallen allies at half health. Earn points together and spend them on your own upgrades.</p>
          {run.team.length < SQUAD_LIMIT && <Invite />}
        </div>}
      <div className="sv-route" data-boss={boss}>
        <div><b>Wave {wave}</b><span>{goal} enemies</span></div>
        <div><Icon name="boss" /><b>{BOSS_NAME}</b><span>{boss ? 'Dodge the red zone' : 'Wave ' + digits(nextBoss(next))}</span></div>
      </div>
      <div className="sv-line">
        <Team run={run} self={self} />
        <small role="status">{run.seconds ? ready + '/' + run.team.length + ' ready · Starts in ' + run.seconds + 's'
          : over ? 'Retry resets points and upgrades' : shop ? 'Ammo refills on start' : 'Solo or co-op'}</small>
      </div>
      <footer>
        <button data-testid="sv-lobby" onClick={() => game.leave()}>Lobby</button>
        {self.ready && locked ? <div className="sv-wait">Ready · Esc to unlock</div> :
          <button className="sv-start" data-testid="sv-ready" disabled={busy} onClick={() => submit(self.ready ? 'cancel' : 'ready')}>
            {self.ready ? 'Cancel ready' : over ? 'Try again' : run.team.length > 1 ? 'Ready up' : 'Start wave ' + wave}
            {!self.ready && <Icon name="go" />}
          </button>}
      </footer>
    </main>
  </div>
}

function CombatMenu({ game, resume }: { game: Game; resume: () => void }) {
  const touch = useGame(s => s.touch)
  const [confirm, setConfirm] = useState(false)
  return <section className="pause">
    <div className="console">
      <div className="kicker">Survival</div>
      <h2>{confirm ? 'Leave this run?' : 'Match menu'}</h2>
      <small>{confirm ? 'You will lose your points and upgrades.' : 'The wave is still running.'}</small>
      {!confirm && <><Settings game={game} />{!touch && <DesktopControls />}</>}
      <div className="menu-actions">
        <button data-testid={confirm ? 'confirm-leave' : 'leave'} onClick={() => confirm ? game.leave() : setConfirm(true)}>
          {confirm ? 'Leave run' : 'Leave'}
        </button>
        <button className="primary" data-testid="resume" onClick={resume}>Resume</button>
      </div>
    </div>
  </section>
}

function Combat({ game, run, self }: Screen) {
  const touch = useGame(s => s.touch)
  const locked = useGame(s => s.locked)
  const players = useGame(s => s.players)
  const [menu, setMenu] = useState(false)
  const boss = run.enemies.find(e => e.kind === 'boss')
  const down = self.hp === 0
  const open = touch ? menu : !locked && !down
  const others = run.team.filter(p => p.id !== self.id)
  return <div className="sv-live" data-testid="sv-wave" data-touch={touch}>
    <Hud />
    <Markers game={game} run={run} self={self} />
    {boss && <Warden game={game} id={boss.id} />}
    <section className="sv-bar">
      <div className="sv-wave">
        <b>Wave {digits(run.wave)}</b>
        <span>{run.kills} / {run.goal}</span>
        <i style={{ width: 100 * run.kills / run.goal + '%' }} />
      </div>
      <div className="sv-purse"><b key={self.points}>{self.points} PTS</b><span><Icon name="armor" />{self.armor}</span></div>
      {boss ? <div className="sv-boss" data-rage={boss.hp <= boss.maxHp / 2}>
        <Icon name="boss" /><b>{BOSS_NAME}</b>{boss.hp <= boss.maxHp / 2 && <strong>Enraged</strong>}
        <span>{boss.hp} / {boss.maxHp}</span>
        <i style={{ width: 100 * boss.hp / boss.maxHp + '%' }} />
      </div> : hasBoss(run.wave) && <small className="sv-warning">{BOSS_NAME} incoming · Dodge the red zone</small>}
    </section>
    <aside className="sv-allies">
      {others.map(p => <div key={p.id}><span>{players.find(q => q.id === p.id)?.name}</span><b>{p.hp ? p.hp + ' HP' : 'Down'}</b></div>)}
    </aside>
    {down && <div className="sv-out">Spectating · Join the next wave</div>}
    {touch && !menu && !down && <TouchControls game={game} />}
    {!open && !menu && <SquadBoard run={run} />}
    {(touch || (down && !locked)) && !menu && <button data-testid="menu" className="touch-menu"
      onClick={() => { game.input.release(); setMenu(true) }}>Menu</button>}
    {(open || menu) && <CombatMenu game={game} resume={() => { setMenu(false); game.resume() }} />}
    {touch && <div className="rotate sv-rotate">Rotate to landscape<button onClick={() => game.leave()}>Lobby</button></div>}
  </div>
}

export function SurvivalGame({ game }: { game: Game }) {
  const run = useGame(s => s.survival)
  const me = useGame(s => s.me)
  const self = run?.team.find(p => p.id === me)
  if (!run || !self) return null
  return run.phase === 'wave' ? <Combat game={game} run={run} self={self} /> : <Camp game={game} run={run} self={self} />
}

import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BOSS_INTERVAL, WEAPONS, WEAPON_IDS, isKnife, type WeaponId } from '@killpot/shared'
import { TEXT } from '../ui/text.ts'
import { useMode } from './modes.ts'
import { MatchLoadout } from './loadout.tsx'
import { setState, useGame } from './store.ts'
import './modes.css'

const es = navigator.language.startsWith('es') || new URLSearchParams(location.search).get('lang') === 'es'
const dockTip = es ? 'Rompe piezas naranjas con 2 disparos o 1 golpe de cuchillo.' :
  'Break orange cover with 2 shots or 1 knife hit.'

const tiltTip = es ? 'Pisa imanes para atraer la bola. Salta desde estrellas para empujarla. Enciende 3 dianas para la multibola.' :
  'Step on magnets to pull the ball. Jump off stars to push it. Light 3 bumpers for multiball.'

const maps = [
  ['foundry', 'Foundry', 'Original indoor arena'],
  ['tilt', 'Tilt', es ? 'Pinball con imanes, estrellas y portales' : 'Pinball, magnets and warp gates'],
  ['drydock', 'Drydock', dockTip],
  ['rift', 'Rift', 'Twin skywalks and a containment lab'],
] as const

const options = [
  ['arena', 'Arena', 'Free arena'],
  ['duel', '1v1', 'Simulated duel'],
  ['trio', '1v1v1', 'Trio room'],
  ['survival', 'Survival', 'Solo or co-op waves'],
] as const

function Invitation({ url, reset }: { url: string; reset: () => void }) {
  const survival = useGame(s => s.mode === 'survival')
  const label = survival ? 'Create a new Survival link' : 'Create a new trio link'
  const [copy, setCopy] = useState<'ready' | 'copied' | 'manual'>('ready')
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopy('copied')
    } catch {
      setCopy('manual')
    }
  }
  return <>
    <div className="invite-actions">
      <button data-testid="copy-invite" onClick={copyLink}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="8" y="8" width="13" height="13" rx="2" /><path d="M15 5V3H3v12h2" />
        </svg>
        <span aria-live="polite">{copy === 'copied' ? 'Link copied' : 'Copy link'}</span>
      </button>
      <button data-testid={survival ? 'new-survival' : 'new-trio'} onClick={reset} aria-label={label} title={label}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10a8 8 0 1 0-.8 6M20 4v6h-6" /></svg>
      </button>
    </div>
    {copy === 'manual' && <input aria-label="Select and copy this invitation" value={url} readOnly autoFocus
      onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()} />}
  </>
}

/** A mode change only sets up the next match. START still owns the player profile and the initial click. */
export function ModePicker() {
  const { map, selectMap, mode, selectMode, invite, invalid, newInvite } = useMode()
  const status = useGame(s => s.status)
  const stakes = useGame(s => s.stakes)
  const busy = status === 'connecting' || status === 'lost'
  if (invalid && mode !== 'survival') return null
  return <div className="mode-picker" data-mode={mode}>
    <div className="kicker"><i className="bars" />Game mode<span>{mode === 'survival' ? '1 TO 3' : mode === 'duel' ? '60 SEC' : TEXT.duration}</span></div>
    <div className="mode-tabs" role="group" aria-label="Game mode">
      {options.map(([id, title, label]) =>
        <button key={id} data-testid={'mode-' + id}
          aria-label={title + ', ' + (id === 'duel' && stakes ? `${stakes.amount} USDT duel, ${TEXT.duel.stakedDemo(stakes.network)}` : label)} aria-pressed={mode === id}
          disabled={busy} onClick={() => selectMode(id)}>{title}</button>
      )}
    </div>
    <div className="map-select" role="group" aria-label="Map">
      {maps.map(([id, label, description]) =>
        <button key={id} disabled={busy} data-map={id} data-testid={'map-' + id} aria-pressed={map === id}
          onClick={() => selectMap(id)} title={description}>
          <span>{label}</span>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2.4" /></svg>
        </button>)}
    </div>
    <div aria-live="polite" className="mode-copy">
      {mode === 'arena' && <>
        <h2>{map === 'drydock' ? 'Drydock' : map === 'rift' ? 'Rift' : map === 'tilt' ? 'Tilt' : TEXT.free}</h2>
        <p>{map === 'drydock' ? dockTip : map === 'rift' ? '8 players. Cross the lab above or below the skywalks.' : map === 'tilt' ? tiltTip : <>8 players. Bots fill open seats. {TEXT.pitch}</>}</p>
      </>}
      {mode === 'duel' && <>
        <h2>Duel <span>{stakes ? (stakes.network === 'devnet' ? 'Devnet' : 'Solana') : 'Simulated'}</span></h2>
        <p>{TEXT.duel.rules}.<br />{stakes ? TEXT.duel.stakedTerms(stakes.amount) : TEXT.duel.terms}</p>
        <a className="watch-entry" data-testid="watch-entry" href="?watch">{TEXT.watch.entry}</a>
      </>}
      {mode === 'trio' && <>
        <h2>{TEXT.trio.title}</h2>
        <p>{TEXT.trio.pitch}</p>
      </>}
      {mode === 'survival' && <>
        <h2>Survival <span>Co-op</span></h2>
        <p>Fight solo or invite 2 friends. Upgrade between waves. Boss every {BOSS_INTERVAL} waves.</p>
      </>}
    </div>
    {invite && <Invitation key={invite} url={invite} reset={newInvite} />}
    {invalid && <button onClick={newInvite}>Create a new link</button>}
    {mode === 'duel' && stakes && <small>{TEXT.duel.stakedDemo(stakes.network)}</small>}
    {mode === 'trio' && <small>{TEXT.trio.rules}</small>}
    {mode === 'survival' && <small>Private room. Points last for one run.</small>}
  </div>
}

const credits = [
  ['ARX-160', 'o0ozexo0o', 'arx-160-weapon-d0fdd93f90bb47eea8c98bbb2ae85d40'],
  ['Sci-Fi No.2', 'SixSong', 'scifi-weapon-no2-c44822dbdbc84a0197b37107940bd4cf'],
  ['Sci-Fi Rifle', 'Slayver', 'sci-fi-rifle-a78881c37ceb4303814279c0807f2f0f'],
  ['Sci-Fi Blade', 'KBLevasseur577', 'sci-fi-blade-adee8ff6f569493ea27667f0f9f5c917'],
] as const

function WeaponPicker() {
  const dialog = useRef<HTMLDialogElement>(null)
  const selected = useGame(s => s.weapon)
  const knife = useGame(s => s.knife)
  const equipped = (id: WeaponId) => id === selected || id === knife
  const availability = useGame(s => s.weaponModels)
  const busy = useGame(s => s.status === 'connecting' || s.status === 'lost')
  const summary = WEAPONS[selected].name + ' + ' + WEAPONS[knife].name
  const status = (id: WeaponId) => {
    if (availability[id] === 'ready') return null
    return availability[id] === 'missing' ? 'Unavailable' : 'Loading…'
  }
  const disabled = (id: WeaponId) => busy || status(id) !== null
  const choose = (weapon: WeaponId) => {
    if (isKnife(weapon)) {
      setState({ knife: weapon, previewKnife: true })
      localStorage.setItem('killpot.knife', weapon)
    } else {
      setState({ weapon, previewKnife: false })
      localStorage.setItem('killpot.weapon', weapon)
    }
    dialog.current?.close()
  }
  return <div className="weapon-picker" role="group" aria-label="Choose a primary and a knife">
    <div className="kicker">Loadout<span aria-live="polite">{status(selected) ?? summary}</span></div>
    {WEAPON_IDS.map(id => {
      const w = WEAPONS[id]
      return <button key={id} data-testid={'weapon-' + id} aria-pressed={equipped(id)}
        disabled={disabled(id)} onClick={() => choose(id)}>
        <span>{w.name}</span>
        <small>{status(id) ?? (isKnife(id) ? 'Knife' : `${w.damage} DMG · ${w.shotsPerSecond}/s`)}</small>
      </button>
    })}
    <button className="compare" data-testid="weapon-stats" aria-label="Compare and equip weapons" aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()}>
      <svg aria-hidden="true" viewBox="0 0 24 16" stroke="currentColor" strokeWidth="3">
        <path d="M2 3h13M2 8h20M2 13h9" />
      </svg>
      <span className="stats-label">Stats</span><span className="gear-label">Gear</span>
    </button>
    <dialog className="weapon-stats" ref={dialog} aria-labelledby="weapon-stats-title">
      <header>
        <h2 id="weapon-stats-title">Primary + knife</h2>
        <button aria-label="Close comparison" onClick={() => dialog.current?.close()}>×</button>
      </header>
      <table>
        <thead><tr>{['Weapon', 'Legs', 'Torso', 'Headshot', 'Rate', 'Magazine', 'Reload', 'Move speed', 'Free'].map(title =>
          <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>{WEAPON_IDS.map(id => {
          const w = WEAPONS[id]
          const melee = isKnife(id)
          return <tr key={id} data-selected={equipped(id)}>
            <th scope="row">{w.name}</th>
            <td data-label="Legs">{w.legDamage}</td>
            <td data-label="Torso">{w.damage}</td>
            <td data-label="Headshot">{w.headDamage}</td>
            <td data-label="Rate">{w.shotsPerSecond}/s</td>
            <td data-label="Magazine">{melee ? 'Melee' : w.magazine}</td>
            <td data-label="Reload">{melee ? 'None' : w.reload + ' s'}</td>
            <td data-label="Move speed">{w.firingSpeedPct}%</td>
            <td><button disabled={disabled(id)} aria-pressed={equipped(id)}
              aria-label={'Equip ' + w.name} onClick={() => choose(id)}>
              {status(id) ?? (equipped(id) ? 'In use' : 'Equip')}
            </button></td>
          </tr>
        })}</tbody>
      </table>
      <details className="model-credits">
        <summary>Model credits · CC BY 4.0</summary>
        {credits.map(([name, author, slug]) =>
          <a key={slug} href={'https://sketchfab.com/3d-models/' + slug} target="_blank" rel="noopener noreferrer">{name} by {author}</a>)}
        <p>Adapted and compressed under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></p>
      </details>
    </dialog>
  </div>
}

/** The lobby mounts its columns again after a match or a visit to the market. */
export function LobbyModes() {
  const playing = useGame(s => s.status === 'playing' || !!s.duel)
  const [column, setColumn] = useState<Element | null>(null)
  const [loadout, setLoadout] = useState<Element | null>(null)
  useLayoutEffect(() => {
    if (playing) return
    const root = document.querySelector('#ui')!
    const find = () => {
      setColumn(root.querySelector('.lobby .modes'))
      setLoadout(root.querySelector('.lobby .loadout'))
    }
    find()
    const changes = new MutationObserver(find)
    changes.observe(root, { childList: true, subtree: true })
    return () => changes.disconnect()
  }, [playing])
  if (playing) return <MatchLoadout />
  return <>
    {column && createPortal(<ModePicker />, column)}
    {loadout && createPortal(<WeaponPicker />, loadout)}
  </>
}

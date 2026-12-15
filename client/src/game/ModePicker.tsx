import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { WEAPONS, type WeaponId } from '@killpot/shared'
import { TEXT } from '../ui/text.ts'
import { useMode } from './modes.ts'
import { MatchLoadout } from './loadout.tsx'
import { setState, useGame } from './store.ts'
import './modes.css'

const options = [
  ['arena', 'Arena', 'Free arena'],
  ['duel', '1v1', 'Simulated duel'],
  ['trio', '1v1v1', 'Trio room'],
] as const

function Invitation({ url, reset }: { url: string; reset: () => void }) {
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
      <button data-testid="new-trio" onClick={reset} aria-label="Create a new trio link" title="Create a new trio link">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10a8 8 0 1 0-.8 6M20 4v6h-6" /></svg>
      </button>
    </div>
    {copy === 'manual' && <input aria-label="Select and copy this invitation" value={url} readOnly autoFocus
      onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()} />}
  </>
}

/** A mode change only sets up the next match. START still owns the player profile and the initial click. */
export function ModePicker() {
  const { map, selectMap, mode, selectMode, invite, invalid, newTrio } = useMode()
  const status = useGame(s => s.status)
  const stakes = useGame(s => s.stakes)
  const busy = status === 'connecting' || status === 'lost'
  if (invalid) return null
  return <div className="mode-picker" data-mode={mode}>
    <div className="kicker"><i className="bars" />Game mode<span>{mode === 'duel' ? '60 SEC' : TEXT.duration}</span></div>
    <div className="mode-tabs" role="group" aria-label="Game mode">
      {options.map(([id, title, label]) =>
        <button key={id} data-testid={'mode-' + id}
          aria-label={title + ', ' + (id === 'duel' && stakes ? `${stakes.amount} USDT duel, ${TEXT.duel.stakedDemo(stakes.network, stakes.chain)}` : label)} aria-pressed={mode === id}
          disabled={busy} onClick={() => selectMode(id)}>{title}</button>
      )}
    </div>
    <div className="map-select" role="group" aria-label="Map">
      {(['foundry', 'tilt'] as const).map(id =>
        <button key={id} disabled={busy} data-testid={'map-' + id} aria-pressed={map === id}
          onClick={() => selectMap(id)} title={id === 'tilt' ? 'Pinball, multiball and warp gates' : 'Original indoor arena'}>
          <span>{id === 'tilt' ? 'Tilt' : 'Foundry'}</span>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2.4" /></svg>
        </button>)}
    </div>
    <div aria-live="polite" className="mode-copy">
      {mode === 'arena' && <>
        <h2>{map === 'tilt' ? 'Tilt' : TEXT.free}</h2>
        <p>{map === 'tilt' ? 'Jump from stars. Run into the ball to score. Light 3 bumpers for multiball.' : <>8 players. Bots fill open seats. {TEXT.pitch}</>}</p>
      </>}
      {mode === 'duel' && <>
        <h2>Duel <span>{stakes ? TEXT.duel.network(stakes.chain, stakes.network) : 'Simulated'}</span></h2>
        <p>{TEXT.duel.rules}.<br />{stakes ? TEXT.duel.stakedTerms(stakes.amount) : TEXT.duel.terms}</p>
      </>}
      {mode === 'trio' && <>
        <h2>{TEXT.trio.title}</h2>
        <p>{TEXT.trio.pitch}</p>
      </>}
    </div>
    {invite && <Invitation key={invite} url={invite} reset={newTrio} />}
    {mode === 'duel' && stakes && <small>{TEXT.duel.stakedDemo(stakes.network, stakes.chain)}</small>}
    {mode === 'trio' && <small>{TEXT.trio.rules}</small>}
  </div>
}

const loadouts = ['gun', 'rifle_c'] as const
const comparison = [
  ['Legs', 'legDamage', ''], ['Torso', 'damage', ''], ['Headshot', 'headDamage', ''],
  ['Shots per second', 'shotsPerSecond', ''],
  ['Magazine', 'magazine', ''], ['Reload', 'reload', ' s'], ['Speed while firing', 'firingSpeedPct', '%'],
] as const

function WeaponPicker() {
  const dialog = useRef<HTMLDialogElement>(null)
  const selected = useGame(s => s.weapon)
  const availability = useGame(s => s.lancer)
  const busy = useGame(s => s.status === 'connecting' || s.status === 'lost')
  const current = WEAPONS[selected]
  const status = (id: WeaponId) => {
    if (id !== 'rifle_c' || availability === 'ready') return null
    return availability === 'loading' ? 'Loading…' : 'Unavailable'
  }
  const disabled = (id: WeaponId) => busy || status(id) !== null
  const choose = (weapon: WeaponId) => {
    setState({ weapon })
    localStorage.setItem('killpot.weapon', weapon)
    dialog.current?.close()
  }
  return <div className="weapon-picker" role="group" aria-label="Weapon">
    <div className="kicker">Weapon<span aria-live="polite">{availability === 'missing' ? 'Lancer unavailable'
      : availability === 'loading' ? 'Loading Lancer' : `${current.magazine} rounds · ${current.reload}s reload`}</span></div>
    {loadouts.map(id => {
      const w = WEAPONS[id]
      return <button key={id} data-testid={'weapon-' + id} aria-pressed={selected === id}
        disabled={disabled(id)} onClick={() => choose(id)}>
        <span><i aria-hidden="true" />{w.name}</span>
        <small>{status(id) ?? `${w.damage} DMG · ${w.shotsPerSecond}/s`}</small>
      </button>
    })}
    <button className="compare" data-testid="weapon-stats" aria-label="Compare weapons" aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()}>
      <svg aria-hidden="true" viewBox="0 0 24 16" stroke="currentColor" strokeWidth="3">
        <path d="M2 3h13M2 8h20M2 13h9" />
      </svg>
      Stats
    </button>
    <dialog className="weapon-stats" ref={dialog} aria-labelledby="weapon-stats-title">
      <header>
        <h2 id="weapon-stats-title">Weapon stats</h2>
        <button aria-label="Close comparison" onClick={() => dialog.current?.close()}>×</button>
      </header>
      <table>
        <thead><tr><th scope="col">Loadout</th>{loadouts.map(id =>
          <th key={id} scope="col" data-selected={selected === id}>{WEAPONS[id].name}</th>)}</tr></thead>
        <tbody>{comparison.map(([title, key, unit]) =>
          <tr key={key}><th scope="row">{title}</th>{loadouts.map(id =>
            <td key={id} data-selected={selected === id}>{WEAPONS[id][key]}{unit}</td>)}</tr>)}</tbody>
        <tfoot><tr><th scope="row">Free choices</th>{loadouts.map(id =>
          <td key={id}><button disabled={disabled(id)} aria-pressed={selected === id}
            aria-label={'Equip ' + WEAPONS[id].name} onClick={() => choose(id)}>
            {status(id) ?? (selected === id ? 'Equipped' : 'Equip')}
          </button></td>)}</tr></tfoot>
      </table>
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

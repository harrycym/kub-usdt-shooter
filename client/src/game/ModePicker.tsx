import { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { TEXT } from '../ui/text.ts'
import { useMode } from './modes.ts'
import { useGame } from './store.ts'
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
  const { mode, selectMode, invite, invalid, newTrio } = useMode()
  const status = useGame(s => s.status)
  const busy = status === 'connecting' || status === 'lost'
  if (invalid) return null
  return <div className="mode-picker" data-mode={mode}>
    <div className="kicker"><i className="bars" />Game mode<span>{mode === 'duel' ? '60 SEC' : TEXT.duration}</span></div>
    <div className="mode-tabs" role="group" aria-label="Game mode">
      {options.map(([id, title, label]) =>
        <button key={id} data-testid={'mode-' + id} aria-label={title + ', ' + label} aria-pressed={mode === id}
          disabled={busy} onClick={() => selectMode(id)}>{title}</button>
      )}
    </div>
    <div aria-live="polite">
      {mode === 'arena' && <>
        <h2>{TEXT.free}</h2>
        <p>8 players. Bots fill open seats. {TEXT.pitch}</p>
      </>}
      {mode === 'duel' && <>
        <h2>Duel <span>Simulated</span></h2>
        <p>{TEXT.duel.rules}.<br />{TEXT.duel.terms}</p>
      </>}
      {mode === 'trio' && <>
        <h2>{TEXT.trio.title}</h2>
        <p>{TEXT.trio.pitch}</p>
      </>}
    </div>
    {invite && <Invitation key={invite} url={invite} reset={newTrio} />}
    <small>{mode === 'duel' ? TEXT.duel.demo : mode === 'trio' ? TEXT.trio.rules : TEXT.guest + ' ' + TEXT.noValue}</small>
  </div>
}

/** The lobby mounts its mode column again after a match or a visit to the market. */
export function LobbyModes() {
  const playing = useGame(s => s.status === 'playing' || !!s.duel)
  const [column, setColumn] = useState<Element | null>(null)
  useLayoutEffect(() => {
    if (playing) return
    const root = document.querySelector('#ui')!
    const find = () => setColumn(root.querySelector('.lobby .modes'))
    find()
    const changes = new MutationObserver(find)
    changes.observe(root, { childList: true, subtree: true })
    return () => changes.disconnect()
  }, [playing])
  return !playing && column && createPortal(<ModePicker />, column)
}

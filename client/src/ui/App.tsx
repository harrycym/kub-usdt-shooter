// Decides which screen is on. The 3D is never here: it draws on its own canvas behind.
import { useEffect, useState } from 'react'
import { COLORS } from '@killpot/shared'
import type { Game } from '../game/game.ts'
import { useGame } from '../game/store.ts'
import { ConnectWallet, useWallet } from '../wallet/index.tsx'
import { DuelEntry, DuelResult, Waiting } from './Duel.tsx'
import { EndScreen } from './EndScreen.tsx'
import { Hud } from './Hud.tsx'
import { Pause } from './Pause.tsx'
import { TouchControls } from './TouchControls.tsx'
import { TEXT } from './text.ts'
import './ui.css'

export const cssColor = (index: number) => `#${(COLORS[index] ?? COLORS[0]).toString(16).padStart(6, '0')}`

/** A phone shows more arena without the browser bars. iPhone does not allow it, and that is fine. */
async function fillScreen(): Promise<void> {
  try {
    await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
    await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape')
  } catch { /* not allowed here */ }
}

export function App({ game }: { game: Game | null }) {
  const status = useGame((s) => s.status)
  const phase = useGame((s) => s.phase)
  const touch = useGame((s) => s.touch)
  const locked = useGame((s) => s.locked)
  const duel = useGame(s => s.duel)
  const [duelMode, setDuelMode] = useState(false)
  const { skins } = useWallet()
  const play = (simulation: boolean) => {
    if (!game) return
    setDuelMode(simulation)
    if (touch) void fillScreen()
    if (simulation) game.startDuel({ skin: 0 })
    else game.start({ skin: skins[0] ?? 0 })
  }

  if (game && duel?.phase === 'waiting') return <Waiting game={game} />
  if (!game || status !== 'playing') return <Start game={game} dropped={duelMode && status === 'away'} play={play} />
  if (duel?.phase === 'finished') return <DuelResult game={game} duel={duel} replay={() => play(true)} />
  if (phase === 'break') return <EndScreen game={game} />
  return (
    <>
      <Hud />
      {touch ? <TouchMenu game={game} /> : !locked && <Pause game={game} />}
      {touch && <Rotate />}
    </>
  )
}

function TouchMenu({ game }: { game: Game }) {
  const [open, setOpen] = useState(false)
  if (open) return <Pause game={game} onResume={() => setOpen(false)} />
  return <>
    <TouchControls game={game} />
    <button className="touch-menu" data-testid="menu" onClick={() => { game.input.release(); setOpen(true) }}>{TEXT.menu}</button>
  </>
}

function Start({ game, dropped, play }: { game: Game | null; dropped: boolean; play: (simulation: boolean) => void }) {
  const status = useGame((s) => s.status)
  const touch = useGame((s) => s.touch)
  const busy = !game || status === 'connecting' || status === 'lost'
  const note = dropped ? TEXT.duel.dropped : { lost: TEXT.lost, away: TEXT.away, error: TEXT.error }[status as string] ?? TEXT.pitch
  return (
    <main className="start">
      <div className="wallet"><ConnectWallet /></div>
      <h1>{TEXT.title}</h1>
      <p>{note}</p>
      <button
        className="primary" disabled={busy} data-testid="start"
        onClick={() => play(false)}
      >
        {!game ? TEXT.loading : busy ? TEXT.connecting : TEXT.start}
      </button>
      <small>{TEXT.guest} {TEXT.noValue}</small>
      <DuelEntry disabled={busy} onPlay={() => play(true)} />
      <small>{TEXT.duel.demo}</small>
      {!touch && <Keys />}
    </main>
  )
}

export function Keys() {
  return (
    <dl className="keys">
      {TEXT.keys.map(([key, what]) => <div key={key}><dt>{key}</dt><dd>{what}</dd></div>)}
    </dl>
  )
}

function Rotate() {
  const [portrait, setPortrait] = useState(() => innerHeight > innerWidth)
  useEffect(() => {
    const look = () => setPortrait(innerHeight > innerWidth)
    addEventListener('resize', look)
    return () => removeEventListener('resize', look)
  }, [])
  return portrait ? <div className="rotate"><i />{TEXT.rotate}</div> : null
}

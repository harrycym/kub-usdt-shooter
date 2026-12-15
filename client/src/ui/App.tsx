// Decides which screen is on. The 3D is never here: it draws on its own canvas behind.
import { useEffect, useState } from 'react'
import { COLORS } from '@killpot/shared'
import type { Game } from '../game/game.ts'
import { useGame } from '../game/store.ts'
import { ConnectWallet, useWallet } from '../wallet/index.tsx'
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
  const { skins } = useWallet()
  const skin = skins[0] ?? 0
  useEffect(() => { if (skin) game?.setProfile({ skin }) }, [game, skin])

  if (status !== 'playing') return <Start game={game} />
  return (
    <>
      <Hud />
      {phase === 'break' ? <EndScreen game={game!} /> : touch ? <TouchControls game={game!} /> : !locked && <Pause game={game!} />}
      {touch && <Rotate />}
    </>
  )
}

function Start({ game }: { game: Game | null }) {
  const status = useGame((s) => s.status)
  const touch = useGame((s) => s.touch)
  const busy = !game || status === 'connecting' || status === 'lost'
  const note = { lost: TEXT.lost, away: TEXT.away, error: TEXT.error }[status as string] ?? TEXT.pitch
  return (
    <main className="start">
      <div className="wallet"><ConnectWallet /></div>
      <h1>{TEXT.title}</h1>
      <p>{note}</p>
      <button
        className="primary" disabled={busy} data-testid="start"
        onClick={() => { if (touch) void fillScreen(); game!.start() }}
      >
        {!game ? TEXT.loading : busy ? TEXT.connecting : status === 'idle' ? TEXT.start : TEXT.again}
      </button>
      <small>{TEXT.guest} {TEXT.noValue}</small>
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

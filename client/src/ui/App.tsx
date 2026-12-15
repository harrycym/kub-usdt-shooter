// Decides which screen is on. The 3D is never here: it draws on its own canvas behind.
import { useEffect, useState } from 'react'
import { COLORS } from '@killpot/shared'
import type { Game } from '../game/game.ts'
import { setState, useGame } from '../game/store.ts'
import { useWallet } from '../wallet/index.tsx'
import { DuelResult, Staking, Waiting } from './Duel.tsx'
import { EndScreen } from './EndScreen.tsx'
import { Lobby, savedPilot, trioInvite, type Pilot } from './Lobby.tsx'
import { Hud } from './Hud.tsx'
import { LiveStandings } from './Standings.tsx'
import { LeaveButton, Pause } from './Pause.tsx'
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
  const { skins, address } = useWallet()
  const [pilot, setPilot] = useState(savedPilot)
  const skin = !trioInvite && skins.includes(pilot.skin) ? pilot.skin : 0
  const entered = useGame(s => s.players.find(p => p.id === s.me)?.address)
  useEffect(() => {
    if (game && !duel && entered && entered.toLowerCase() === address?.toLowerCase()) game.setProfile({ skin })
  }, [address, entered, game, skin, duel])
  // Whether duels use real Solana stakes is the server's choice.
  useEffect(() => {
    fetch('/api/health').then(r => r.json()).then((h: { stakes?: { network: 'devnet' | 'mainnet'; amount: string } | null }) => {
      setState({ stakes: h.stakes ?? null })
    }).catch(() => {})
  }, [])
  const edit = (change: Partial<Pilot>) => setPilot(p => ({ ...p, ...change }))
  const play = (simulation: boolean) => {
    if (!game) return
    setDuelMode(simulation)
    if (touch) void fillScreen()
    const name = pilot.name.replace(/[^\p{L}\p{N} _.-]/gu, '').replace(/\s+/g, ' ').trim() || TEXT.nameHint
    const profile = { name, character: pilot.character, skin: simulation ? 0 : skin }
    edit({ name })
    localStorage.setItem('killpot.name', name)
    localStorage.setItem('killpot.character', pilot.character)
    if (simulation) game.startDuel(profile)
    else game.start(profile)
  }

  if (game && duel?.phase === 'waiting') return <Waiting game={game} />
  if (game && duel?.phase === 'staking' && duel.stake) return <Staking game={game} duel={duel} />
  if (!game || status !== 'playing') return <Lobby game={game} pilot={{ ...pilot, skin }} edit={edit} connected={!!address} dropped={duelMode && status === 'away'} play={play} />
  if (duel?.phase === 'finished') return <DuelResult game={game} duel={duel} replay={() => play(true)} />
  if (phase === 'break') return <EndScreen game={game} />
  return (
    <>
      <Hud />
      {touch ? <TouchMenu game={game} /> : locked ? <LiveStandings /> : <Pause game={game} />}
      {touch && <Rotate game={game} />}
    </>
  )
}

function TouchMenu({ game }: { game: Game }) {
  const [open, setOpen] = useState(false)
  if (open) return <Pause game={game} onResume={() => setOpen(false)} />
  return <>
    <TouchControls game={game} />
    <LiveStandings touch />
    <button className="touch-menu" data-testid="menu" onClick={() => { game.input.release(); setOpen(true) }}>{TEXT.menu}</button>
  </>
}

export function Keys() {
  return (
    <dl className="keys">
      {TEXT.keys.map(([key, what]) => <div key={key}><dt>{key}</dt><dd>{what}</dd></div>)}
    </dl>
  )
}

function Rotate({ game }: { game: Game }) {
  const duel = useGame(s => s.duel)
  const [portrait, setPortrait] = useState(() => innerHeight > innerWidth)
  useEffect(() => {
    const look = () => setPortrait(innerHeight > innerWidth)
    addEventListener('resize', look)
    return () => removeEventListener('resize', look)
  }, [])
  return portrait ? (
    <div className="rotate">
      <i />{TEXT.rotate}
      {duel && <small>{duel.stake ? TEXT.duel.exitStaked : TEXT.duel.exit}</small>}
      <LeaveButton game={game} label={TEXT.lobby} />
    </div>
  ) : null
}

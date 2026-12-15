import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import { Game } from './game/game.ts'
import { LobbyModes } from './game/ModePicker.tsx'
import { getState, setState, useGame } from './game/store.ts'
import { SurvivalGame } from './game/survival/SurvivalGame.tsx'
import { createLook } from './look/index.ts'
import { App } from './ui/App.tsx'
import { WalletProvider } from './wallet/index.tsx'
import './style.css'

const root = createRoot(document.querySelector('#ui')!)
function Screens({ game }: { game: Game | null }) {
  const survival = useGame(s => s.status === 'playing' && !!s.survival)
  return <>{game && survival ? <SurvivalGame game={game} /> : <App game={game} />}<LobbyModes /></>
}
const show = (game: Game | null) => root.render(<StrictMode><WalletProvider><Screens game={game} /></WalletProvider></StrictMode>)
/** ?watch opens the duel screen for viewers: no wallet, no seat, nothing to press but the camera. Players never load it. */
const watch = new URLSearchParams(location.search).has('watch') ? await import('./watch/index.tsx') : null
// The button is there at once. It says it is loading until the arena is in.
if (watch) root.render(<StrictMode><watch.WatchApp watcher={null} /></StrictMode>)
else show(null)

const canvas = document.querySelector<HTMLCanvasElement>('#game')!
const quality = getState().touch || navigator.hardwareConcurrency <= 4 ? 'mobile' : 'high'
const renderer = new WebGLRenderer({ canvas, antialias: quality === 'high', powerPreference: 'high-performance' })
const scene = new Scene()
const camera = new PerspectiveCamera(65, 1, 0.05, 200)
scene.add(camera)

const look = await createLook({ renderer, scene, camera, quality })
const debug = new URLSearchParams(location.search).has('debug')
let last = performance.now()
const loop = (frame: (dt: number) => void) => renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.25, Math.max(0, (now - last) / 1000))
  last = now
  frame(dt)
})

if (watch) {
  const watcher = new watch.Watcher(scene, camera, look, quality)
  if (debug) Object.assign(window, { killpot: { watcher, getWatch: watch.getWatch, setWatch: watch.setWatch, look, renderer } })
  loop((dt) => watcher.frame(dt))
  root.render(<StrictMode><watch.WatchApp watcher={watcher} /></StrictMode>)
} else {
  const game = new Game(renderer, scene, camera, look, quality)
  // For the automatic player in tools/autoplay.mjs. It only reads and presses what a person could.
  if (debug) Object.assign(window, { killpot: { game, getState, look, renderer } })
  loop((dt) => game.frame(dt))
  setState({ status: 'idle' })
  show(game)
}

// Only the server's player event changes the active slot. Lobby preference stays independent.
import { WEAPONS } from '@killpot/shared'
import type { Net } from './net.ts'
import { getState, useGame, type GameState } from './store.ts'
import './loadout.css'

const slots = ['gun', 'rifle_c', 'pulse'] as const
const active = (s: GameState) => s.status === 'playing' && s.alive && s.phase === 'play'
  && !s.touch && s.locked && (!s.duel || s.duel.phase === 'playing')

export function bindLoadout(canvas: HTMLCanvasElement, net: Net): void {
  addEventListener('keydown', e => {
    if (e.repeat || e.defaultPrevented || e.isComposing || e.altKey || e.metaKey || e.ctrlKey) return
    if (document.hidden || document.pointerLockElement !== canvas || !active(getState())) return
    if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches('input,textarea,select'))) return
    const weapon = slots.find((_, i) => e.code === 'Digit' + (i + 1))
    if (!weapon || (weapon === 'rifle_c' && getState().lancer !== 'ready')) return
    e.preventDefault()
    net.send({ t: 'equip', weapon })
  })
}

export function MatchLoadout() {
  const visible = useGame(active)
  const selected = useGame(s => s.players.find(p => p.id === s.me)?.weapon)
  const lancer = useGame(s => s.lancer)
  const charged = useGame(s => s.ammo > 0)
  if (!visible) return null
  return <div className="match-loadout" role="group" aria-label="Equipment">
    {slots.map((id, i) => <span key={id} data-slot={id} aria-current={selected === id}
      aria-disabled={id === 'rifle_c' && lancer !== 'ready'}>
      <kbd>{i + 1}</kbd>{WEAPONS[id].name}
      {id === 'pulse' && selected === id && <i aria-label={charged ? 'Ready' : 'Charging'} data-ready={charged} />}
    </span>)}
  </div>
}

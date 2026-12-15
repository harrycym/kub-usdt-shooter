// Only the server's player event changes the active slot. Lobby preference stays independent.
import { WEAPONS, isKnife } from '@killpot/shared'
import { actions, matches } from './bindings.ts'
import type { Net } from './net.ts'
import { getState, useGame, type GameState } from './store.ts'
import './loadout.css'

const slots = (knife: GameState['knife']) => ['gun', 'rifle_c', knife, 'arx160', 'scifi2', 'scifi_rifle'] as const
const active = (s: GameState) => s.status === 'playing' && s.alive && s.phase === 'play'
  && !s.touch && s.locked && (!s.duel || s.duel.phase === 'playing') && (!s.survival || s.survival.phase === 'wave')

export function bindLoadout(canvas: HTMLCanvasElement, net: Net): void {
  addEventListener('keydown', e => {
    if (e.repeat || e.defaultPrevented || e.isComposing || e.altKey || e.metaKey || e.ctrlKey) return
    const state = getState()
    if (document.hidden || document.pointerLockElement !== canvas || !active(state)) return
    if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches('input,textarea,select'))) return
    const weapon = slots(state.knife).find((_, i) => e.code === 'Digit' + (i + 1))
    if (!weapon || state.weaponModels[weapon] !== 'ready') return
    // A saved desktop binding on 4, 5 or 6 still owns that key.
    if (actions.some(action => matches(action, e.code))) return
    e.preventDefault()
    net.send({ t: 'equip', weapon })
  })
}

export function MatchLoadout() {
  const visible = useGame(active)
  const selected = useGame(s => s.players.find(p => p.id === s.me)?.weapon)
  const knife = useGame(s => s.knife)
  const models = useGame(s => s.weaponModels)
  const charged = useGame(s => s.ammo > 0)
  if (!visible) return null
  return <div className="match-loadout" role="group" aria-label="Equipment">
    {slots(knife).map((id, i) => <span key={id} data-slot={id} aria-current={selected === id}
      aria-disabled={models[id] !== 'ready'}>
      {!actions.some(action => matches(action, 'Digit' + (i + 1))) && <kbd>{i + 1}</kbd>}{WEAPONS[id].name}
      {isKnife(id) && selected === id && <i aria-label={charged ? 'Ready' : 'Charging'} data-ready={charged} />}
    </span>)}
  </div>
}

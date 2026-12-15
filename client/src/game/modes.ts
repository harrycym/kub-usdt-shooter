// The lobby and the game share one selection. A trio is created on the first
// connection, so choosing a mode or copying an invite never occupies a seat.
import type { MapId } from '@killpot/shared'
import { getState, setState, useGame, type GameMode } from './store.ts'

const original = new URLSearchParams(location.search).get('room') ?? ''
const arenaRoom = /^room-\d{1,3}$/.test(original) ? original : ''
const valid = (room: string) => /^trio-[a-z0-9]{6,32}$/.test(room)

function createRoom(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return 'trio-' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

function choose(mode: GameMode, fresh = false): void {
  const state = getState()
  if (state.status === 'playing' || state.status === 'connecting' || state.status === 'lost') return
  const trioRoom = mode === 'trio' && (fresh || !valid(state.trioRoom)) ? createRoom() : state.trioRoom
  const room = mode === 'trio' ? trioRoom : mode === 'arena' ? arenaRoom : ''
  const url = new URL(location.href)
  if (room) url.searchParams.set('room', room)
  else url.searchParams.delete('room')
  history.replaceState(history.state, '', url)
  setState({ mode, trioRoom, status: state.status === 'loading' ? 'loading' : 'idle' })
}

function selectMap(map: MapId) {
  const state = getState()
  if (map === state.map || !['idle', 'loading', 'full', 'away', 'error'].includes(state.status)) return
  const url = new URL(location.href)
  if (map === 'foundry') url.searchParams.delete('map')
  else url.searchParams.set('map', map)
  // A shared link always describes one particular room and one map.
  const trioRoom = state.mode === 'trio' ? createRoom() : ''
  if (state.mode === 'trio') url.searchParams.set('room', trioRoom)
  history.replaceState(history.state, '', url)
  setState({ map, trioRoom })
}

const selectMode = (mode: GameMode) => choose(mode)
const newTrio = () => choose('trio', true)

export function useMode() {
  const map = useGame(s => s.map)
  const mode = useGame(s => s.mode)
  const room = useGame(s => s.trioRoom)
  const invalid = mode === 'trio' && !valid(room)
  // Deliberately leave debug flags, URL fragments and other local options out.
  const invite = mode === 'trio' && !invalid ? new URL('/?room=' + room + (map === 'tilt' ? '&map=tilt' : ''), location.origin).href : ''
  return { map, selectMap, mode, selectMode, invite, invalid, newTrio }
}

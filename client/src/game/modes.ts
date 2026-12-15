// The lobby and the game share one selection. A trio is created on the first
// connection, so choosing a mode or copying an invite never occupies a seat.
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

const selectMode = (mode: GameMode) => choose(mode)
const newTrio = () => choose('trio', true)

export function useMode() {
  const mode = useGame(s => s.mode)
  const room = useGame(s => s.trioRoom)
  const invalid = mode === 'trio' && !valid(room)
  // Deliberately leave debug flags, URL fragments and other local options out.
  const invite = mode === 'trio' && !invalid ? new URL('/?room=' + room, location.origin).href : ''
  return { mode, selectMode, invite, invalid, newTrio }
}

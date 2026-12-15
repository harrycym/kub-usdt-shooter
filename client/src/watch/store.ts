// What the watch screens can know. The watcher writes it, React reads it. Separate from the player's store.
import { useSyncExternalStore } from 'react'
import { mapId, type DuelState, type LiveDuel, type MapId, type PlayerInfo, type Result } from '@killpot/shared'
import type { FeedItem } from '../game/store.ts'

/** follow: behind one player. overview: high up, both in sight. auto: follows whoever made the last kill. */
export type Shot = 'auto' | 'follow' | 'overview'

export interface WatchState {
  /** looking: no duel picked yet, the list is checked every few seconds. live: watching `room`. */
  status: 'looking' | 'connecting' | 'live' | 'ended' | 'full'
  /** The duel asked for in the link. Empty: any live duel, one after another. */
  wanted: string
  /** The arena of the duel asked for, or of the duel on screen. */
  map: MapId
  room: string
  duels: LiveDuel[]
  players: PlayerInfo[]
  /** By player id, as of the step on screen. */
  health: Record<number, number>
  duel: DuelState | null
  phase: 'play' | 'break'
  left: number
  feed: FeedItem[]
  results: Result[] | null
  viewers: number
  shot: Shot
  /** The player the camera is behind, in follow and auto. */
  follow: number
  /** The last kill, for the big banner. `id` changes every time. */
  banner: { id: number; killer: PlayerInfo; victim: PlayerInfo; head: boolean } | null
  muted: boolean
  /** No buttons, only the match: for a projector. */
  clean: boolean
}

const params = new URLSearchParams(location.search)
const wanted = (params.get('watch') ?? '').toLowerCase()

let state: WatchState = {
  status: 'looking', wanted: /^duel-\d{1,3}$/.test(wanted) ? wanted : '', map: mapId(params.get('map')), room: '', duels: [], players: [], health: {}, duel: null,
  phase: 'play', left: 0, feed: [], results: null, viewers: 0, shot: 'auto', follow: -1, banner: null,
  muted: true, clean: params.has('clean'),
}
const listeners = new Set<() => void>()

export const getWatch = (): WatchState => state

export function setWatch(patch: Partial<WatchState>): void {
  const keys = Object.keys(patch) as (keyof WatchState)[]
  if (keys.every((k) => Object.is(state[k], patch[k]))) return
  state = { ...state, ...patch }
  for (const f of listeners) f()
}

const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => { listeners.delete(f) }
}

/** Reads one piece of the state. `pick` must return something stored, not a new object. */
export function useWatch<T>(pick: (s: WatchState) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state))
}

/** The link that opens this duel for a viewer, on this same site. Each arena has its own duel-1, so the link names it. */
export function watchLink(room: string, map: MapId): string {
  const url = new URL('/', location.href)
  url.searchParams.set('watch', room)
  if (map !== 'foundry') url.searchParams.set('map', map)
  return url.href
}

// Where the objects live. Everything that asks for one goes through here, so they are always created in Asia.
import type { MapId } from '@killpot/shared'
import type { Env } from './env.ts'

const PLACE = { locationHint: 'apac' } as const

// Keep existing room IDs valid. A map has its own queue even when room numbers coincide.
const scope = (name: string, map: MapId) => map === 'foundry' ? name : map + '/' + name
export const lobbyOf = (env: Env, map: MapId) => env.LOBBY.get(env.LOBBY.idFromName(scope('lobby', map)), PLACE)
export const roomOf = (env: Env, name: string, map: MapId) => env.ROOMS.get(env.ROOMS.idFromName(scope(name, map)), PLACE)

// Where the objects live. Everything that asks for one goes through here, so they are always created in Asia.
import type { Env } from './env.ts'

const PLACE = { locationHint: 'apac' } as const

export const lobbyOf = (env: Env) => env.LOBBY.get(env.LOBBY.idFromName('lobby'), PLACE)
export const roomOf = (env: Env, name: string) => env.ROOMS.get(env.ROOMS.idFromName(name), PLACE)

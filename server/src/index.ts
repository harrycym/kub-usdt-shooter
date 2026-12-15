// The Worker: the page is served by Cloudflare, /ws puts a player in a room and /api answers small questions.
import { mapId, ADDRESSES, CHAIN_ID, MAPS, NETWORK, RECORD_MATCHES, SEATS, SURVIVAL_ROOM, type LiveDuel, type MapId } from '@killpot/shared'
import type { Env } from './env.ts'
import { lobbyOf, roomOf } from './places.ts'
import { createStakes } from './chain/stakes.ts'

export { ChainQueue } from './chain/index.ts'
export { LobbyObject } from './lobby.ts'
export { RoomObject } from './room/object.ts'

const MAX_TRIES = 5
/** Only 1v1 duels can be watched. */
const WATCHABLE = /^duel-\d{1,3}$/
/** The most duels the watch list shows. */
const LISTED = 12

/** Asks the lobby for a room and hands the socket over to it. /ws?room=room-2 goes to that one, to play with friends. */
async function play(request: Request, env: Env): Promise<Response> {
  if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 })
  const url = new URL(request.url)
  const map = mapId(url.searchParams.get('map'))
  const duel = url.searchParams.get('mode') === 'duel'
  const wanted = !duel && url.searchParams.get('room')
  // An invitation must never silently send a friend to a different match.
  if (wanted && /^(trio|survival)-/i.test(wanted)) {
    if (!/^trio-[a-z0-9]{6,32}$/i.test(wanted) && !SURVIVAL_ROOM.test(wanted)) return new Response('Invalid room code', { status: 400 })
    const name = wanted.toLowerCase()
    url.searchParams.set('room', name)
    return roomOf(env, name, map).fetch(new Request(url, request))
  }
  const full: string[] = []
  for (let i = 0; i < MAX_TRIES; i++) {
    const name = i === 0 && wanted && /^room-\d{1,3}$/.test(wanted) ? wanted : await lobbyOf(env, map).assign(full, duel)
    url.searchParams.set('room', name)
    const answer = await roomOf(env, name, map).fetch(new Request(url, request))
    if (answer.status !== 409) return answer
    full.push(name)
  }
  return new Response('Every room is full', { status: 503 })
}

/** /ws?watch=duel-1&map=tilt goes straight to that room as a viewer: no seat, no wallet, no lobby. */
function watch(request: Request, env: Env): Response | Promise<Response> {
  if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 })
  const url = new URL(request.url)
  const name = url.searchParams.get('watch')?.toLowerCase() ?? ''
  if (!WATCHABLE.test(name)) return new Response('Invalid duel', { status: 400 })
  url.searchParams.set('room', name)
  url.searchParams.set('watch', '1')
  return roomOf(env, name, mapId(url.searchParams.get('map'))).fetch(new Request(url, request))
}

/** The duels being played now on every map, for the watch screen. */
async function duels(env: Env): Promise<Response> {
  const maps = Object.keys(MAPS) as MapId[]
  const rooms = (await Promise.all(maps.map(async (map) => (await lobbyOf(env, map).duels()).map((name) => ({ name, map })))))
    .flat().slice(0, LISTED)
  const found: (LiveDuel | null)[] = await Promise.all(rooms.map(async ({ name, map }) => {
    try { return await roomOf(env, name, map).detail() as LiveDuel | null } catch { return null }
  }))
  const list = found.filter((d) => d !== null)
  return Response.json({ duels: list }, { headers: { 'cache-control': 'no-store' } })
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (pathname === '/ws') return new URL(request.url).searchParams.has('watch') ? watch(request, env) : play(request, env)
    if (pathname === '/api/duels') return duels(env)
    if (pathname === '/api/health') {
      const stakes = createStakes(env)
      return Response.json({
        ok: true, seats: SEATS, network: env.KUB_NETWORK,
        ...(env.KUB_NETWORK === NETWORK && { chainId: CHAIN_ID[NETWORK], arena: ADDRESSES[NETWORK].arena, skins: ADDRESSES[NETWORK].skins }),
        matchRecording: env.KUB_NETWORK === NETWORK && RECORD_MATCHES[NETWORK] && !!env.SERVER_PRIVATE_KEY,
        stakes: stakes && { network: stakes.network, amount: stakes.amount },
      }, { headers: { 'Cache-Control': 'no-store' } })
    }
    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>

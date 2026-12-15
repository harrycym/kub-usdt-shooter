// The Worker: the page is served by Cloudflare, /ws puts a player in a room and /api answers small questions.
import { mapId, ADDRESSES, CHAIN_ID, NETWORK, RECORD_MATCHES, SEATS } from '@killpot/shared'
import type { Env } from './env.ts'
import { lobbyOf, roomOf } from './places.ts'
import { createStakes } from './chain/stakes.ts'

export { ChainQueue } from './chain/index.ts'
export { LobbyObject } from './lobby.ts'
export { RoomObject } from './room/object.ts'

const MAX_TRIES = 5

/** Asks the lobby for a room and hands the socket over to it. /ws?room=room-2 goes to that one, to play with friends. */
async function play(request: Request, env: Env): Promise<Response> {
  if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 })
  const url = new URL(request.url)
  const map = mapId(url.searchParams.get('map'))
  const duel = url.searchParams.get('mode') === 'duel'
  const wanted = !duel && url.searchParams.get('room')
  // An invitation must never silently send a friend to a different match.
  if (wanted && /^trio-/i.test(wanted)) {
    if (!/^trio-[a-z0-9]{6,32}$/i.test(wanted)) return new Response('Invalid trio code', { status: 400 })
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

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (pathname === '/ws') return play(request, env)
    if (pathname === '/api/health') {
      const stakes = createStakes(env)
      return Response.json({
        ok: true, seats: SEATS, network: env.KUB_NETWORK,
        ...(env.KUB_NETWORK === NETWORK && { chainId: CHAIN_ID[NETWORK], arena: ADDRESSES[NETWORK].arena, skins: ADDRESSES[NETWORK].skins }),
        matchRecording: env.KUB_NETWORK === NETWORK && RECORD_MATCHES[NETWORK] && !!env.SERVER_PRIVATE_KEY,
        stakes: stakes && { chain: stakes.chain, network: stakes.network, amount: stakes.amount, ...(stakes.chain === 'kub' && { kub: stakes.kub }) },
      }, { headers: { 'Cache-Control': 'no-store' } })
    }
    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>

// The Worker: the page is served by Cloudflare, /ws puts a player in a room and /api answers small questions.
import { DurableObject } from 'cloudflare:workers'
import { SEATS } from '@killpot/shared'
import type { Env } from './env.ts'

export { ChainQueue } from './chain/index.ts'

/** Sends each player to a room with free seats. There is only one. */
export class LobbyObject extends DurableObject<Env> {}

/** One room. The rules live in room/room.ts, which knows nothing about Cloudflare. */
export class RoomObject extends DurableObject<Env> {
  async fetch(): Promise<Response> {
    return new Response('Not yet', { status: 501 })
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/api/health') return Response.json({ ok: true, seats: SEATS, network: env.KUB_NETWORK })
    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>

// The Cloudflare side of a room: sockets and clock. The rules are in room.ts.
import { DurableObject } from 'cloudflare:workers'
import { mapId, TICK_RATE, type LiveDuel } from '@killpot/shared'
import { createChain } from '../chain/index.ts'
import { createStakes } from '../chain/stakes.ts'
import type { Env } from '../env.ts'
import { lobbyOf } from '../places.ts'
import { Room, type Link } from './room.ts'

const TICK_MS = 1000 / TICK_RATE
/** If the machine stalls, how many steps it may catch up at once. The rest of the time is lost for everyone. */
const MAX_CATCH_UP = 5
const REPORT_MS = 30_000

export class RoomObject extends DurableObject<Env> {
  private room: Room | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private due = 0
  private reported = 0

  async fetch(request: Request): Promise<Response> {
    const params = new URL(request.url).searchParams
    const name = params.get('room')!
    if (params.has('watch')) return this.watch()
    const map = mapId(params.get('map'))
    // The lobby can reuse an empty room before the next tick clears it.
    // A rematch must never hit the previous duel's closed seats.
    if (!this.room?.humans) {
      this.room?.closeViewers()
      this.room = new Room({ name, map, chain: createChain(this.env), stakes: name.startsWith('duel-') ? createStakes(this.env) : null })
    }
    const room = this.room
    // Public rooms can retry via the lobby. An invited guest needs the actual reason.
    if (!room.accepting && !/^(trio|survival)-/.test(name)) return new Response('Full', { status: 409 })

    const [client, server] = Object.values(new WebSocketPair())
    server.accept()
    if (!room.accepting) {
      server.send(JSON.stringify({ t: 'full' }))
      server.close(1000)
      return new Response(null, { status: 101, webSocket: client })
    }
    let open = true
    const id = room.join({
      send: (text) => { if (open) try { server.send(text) } catch { leave() } },
      close: () => { try { server.close(1000) } catch { /* already closed */ } leave() },
    })
    const leave = () => {
      if (!open) return
      open = false
      room.leave(id)
      this.report(name)
    }
    server.addEventListener('message', (e) => { if (typeof e.data === 'string') room.message(id, e.data) })
    server.addEventListener('close', () => { try { server.close() } catch { /* already closed */ } leave() })
    server.addEventListener('error', leave)

    this.report(name)
    if (!this.timer) {
      this.due = Date.now()
      this.loop(name)
    }
    return new Response(null, { status: 101, webSocket: client })
  }

  /** For the list of duels to watch. null when nothing is being played here. */
  detail(): LiveDuel | null {
    return this.room?.live() ?? null
  }

  /** A viewer never takes a seat, sends no input and never keeps the room running. With nobody playing, it hears `quiet`. */
  private watch(): Response {
    const [client, server] = Object.values(new WebSocketPair())
    server.accept()
    const room = this.room
    let id: number | null = null
    let open = true
    const leave = () => {
      if (!open) return
      open = false
      if (id !== null) room?.unwatch(id)
    }
    const link: Link = {
      send: (text) => { if (open) try { server.send(text) } catch { leave() } },
      close: () => { try { server.close(1000) } catch { /* already closed */ } leave() },
    }
    id = room?.humans ? room.watch(link) : null
    if (id === null || !room) {
      open = false
      server.send(JSON.stringify({ t: room?.humans ? 'full' : 'quiet' }))
      server.close(1000)
      return new Response(null, { status: 101, webSocket: client })
    }
    const viewer = id
    server.addEventListener('message', (e) => { if (typeof e.data === 'string') room.watchMessage(viewer, e.data) })
    server.addEventListener('close', () => { try { server.close() } catch { /* already closed */ } leave() })
    server.addEventListener('error', leave)
    return new Response(null, { status: 101, webSocket: client })
  }

  private loop(name: string): void {
    const room = this.room!
    const now = Date.now()
    let steps = 0
    while (this.due <= now && steps < MAX_CATCH_UP) {
      room.tick()
      this.due += TICK_MS
      steps++
    }
    if (this.due <= now) this.due = now + TICK_MS
    if (room.humans === 0) {
      // Nobody is playing: stop the clock and forget the match, so it costs nothing. Viewers alone keep nothing running.
      room.closeViewers()
      this.timer = null
      this.room = null
      return
    }
    if (now - this.reported > REPORT_MS) this.report(name)
    this.timer = setTimeout(() => this.loop(name), Math.max(1, this.due - Date.now()))
  }

  private report(name: string): void {
    this.reported = Date.now()
    if (/^(trio|survival)-/.test(name)) return
    const room = this.room
    if (!room) return
    // A finished duel cannot refill the seat of someone who left.
    const taken = room.humans && !room.accepting ? room.capacity : room.humans
    this.ctx.waitUntil(lobbyOf(this.env, room.map.id).report(name, taken).catch(() => {}))
  }
}

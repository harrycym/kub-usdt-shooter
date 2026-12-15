// The socket with the room. It only carries messages: what they mean is in game.ts.
import type { MapId, ClientMessage, RoomMessage } from '@killpot/shared'

const PING_MS = 2000

export class Net {
  ping = 0
  private ws: WebSocket | null = null
  private nextPing = 0

  /** onClose gets true when it was the room that let us go, and false when the connection dropped. */
  open(room: string, hello: ClientMessage, onMessage: (m: RoomMessage) => void, onClose: (byRoom: boolean) => void, duel = false, map: MapId = 'foundry'): void {
    this.close()
    const url = new URL('/ws', location.href)
    url.protocol = url.protocol.replace('http', 'ws')
    if (map !== 'foundry') url.searchParams.set('map', map)
    if (duel) url.searchParams.set('mode', 'duel')
    else if (room) url.searchParams.set('room', room)
    const ws = new WebSocket(url)
    this.ws = ws
    ws.onopen = () => {
      if (ws !== this.ws) return
      this.nextPing = this.ping = 0
      this.send(hello)
    }
    ws.onmessage = (e) => {
      if (ws !== this.ws) return
      const m = JSON.parse(e.data as string) as RoomMessage
      if (m.t === 'pong') this.ping = performance.now() - m.c
      else onMessage(m)
    }
    ws.onclose = (e) => {
      if (ws !== this.ws) return
      this.close()
      onClose(e.code === 1000)
    }
  }

  send(m: ClientMessage): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return
    if (m.t === 'i' && performance.now() >= this.nextPing) {
      m.ping = Math.round(performance.now())
      this.nextPing = m.ping + PING_MS
    }
    this.ws.send(JSON.stringify(m))
  }

  close(): void {
    const ws = this.ws
    this.ws = null
    ws?.close()
  }
}

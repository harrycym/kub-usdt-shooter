// The socket with the room. It only carries messages: what they mean is in game.ts.
import type { ClientMessage, RoomMessage } from '@killpot/shared'

const PING_MS = 2000

export class Net {
  ping = 0
  private ws: WebSocket | null = null
  private timer = 0

  /** onClose gets true when it was the room that let us go, and false when the connection dropped. */
  open(room: string, hello: ClientMessage, onMessage: (m: RoomMessage) => void, onClose: (byRoom: boolean) => void): void {
    this.close()
    const url = new URL('/ws', location.href)
    url.protocol = url.protocol.replace('http', 'ws')
    if (room) url.searchParams.set('room', room)
    const ws = new WebSocket(url)
    this.ws = ws
    ws.onopen = () => {
      this.send(hello)
      this.timer = window.setInterval(() => this.send({ t: 'ping', c: Math.round(performance.now()) }), PING_MS)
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
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m))
  }

  close(): void {
    clearInterval(this.timer)
    const ws = this.ws
    this.ws = null
    ws?.close()
  }
}

// The rules of a room. Nothing here knows about Cloudflare, so it also runs on Node.
import type { ChainPort, NetworkName } from '@killpot/shared'

export interface Link { send(text: string): void; close(): void }
export interface RoomOptions { name: string; chain: ChainPort; network: NetworkName }

export class Room {
  private links = new Map<number, Link>()
  private step = 0
  private next = 1
  constructor(_: RoomOptions) {}
  get humans() { return this.links.size }
  join(link: Link): number { this.links.set(this.next, link); return this.next++ }
  leave(id: number) { this.links.delete(id) }
  message(id: number, text: string) {
    const m = JSON.parse(text)
    if (m.t === 'ping') this.links.get(id)?.send(JSON.stringify({ t: 'pong', c: m.c }))
  }
  tick() {
    this.step++
    for (const l of this.links.values()) l.send(JSON.stringify({ t: 's', k: this.step }))
  }
}

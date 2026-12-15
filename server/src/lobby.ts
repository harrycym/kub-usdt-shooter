// Sends each player to the fullest room that still has a seat. There is a single lobby for everyone.
import { DurableObject } from 'cloudflare:workers'
import { SEATS } from '@killpot/shared'
import type { Env } from './env.ts'

/** A room that has been silent for this long is taken as empty. Rooms report every 30 seconds. */
const SILENT_MS = 90_000
/** A player who was sent to a room and has not arrived yet still counts for this long. */
const ARRIVING_MS = 5_000

interface Entry { humans: number; at: number; arriving: number[] }

export class LobbyObject extends DurableObject<Env> {
  private rooms = new Map<string, Entry>()

  /** The name of the room to enter. `full` are the ones that already said no. */
  assign(full: string[], duel = false): string {
    const now = Date.now()
    const prefix = duel ? 'duel-' : 'room-'
    const capacity = duel ? 2 : SEATS
    let best = ''
    let most = -1
    for (const [name, room] of this.rooms) {
      if (now - room.at > SILENT_MS) { this.rooms.delete(name); continue }
      if (!name.startsWith(prefix)) continue
      room.arriving = room.arriving.filter((t) => now - t < ARRIVING_MS)
      const taken = room.humans + room.arriving.length
      if (taken < capacity && taken > most && !full.includes(name)) { best = name; most = taken }
    }
    if (!best) {
      let n = 1
      while (this.rooms.has(prefix + n) || full.includes(prefix + n)) n++
      best = prefix + n
      this.rooms.set(best, { humans: 0, at: now, arriving: [] })
    }
    this.rooms.get(best)!.arriving.push(now)
    return best
  }

  /** The duel rooms with people in them, for the watch screen. */
  duels(): string[] {
    const now = Date.now()
    return [...this.rooms].filter(([name, room]) => name.startsWith('duel-') && room.humans > 0 && now - room.at <= SILENT_MS).map(([name]) => name)
  }

  /** Each room calls it when someone comes or goes, and every 30 seconds while it has people. */
  report(name: string, humans: number): void {
    if (humans === 0) { this.rooms.delete(name); return }
    const room = this.rooms.get(name)
    if (!room) this.rooms.set(name, { humans, at: Date.now(), arriving: [] })
    else {
      if (humans > room.humans) room.arriving.splice(0, humans - room.humans)
      room.humans = humans
      room.at = Date.now()
    }
  }
}

// Local simulation only. The room creates one pot when both seats start playing.
import type { DuelState } from '@killpot/shared'

export interface MockDuelFunds {
  readonly simulated: true
  readonly status: 'locked' | 'paid' | 'refunded'
  readonly pot: number
  readonly balances: Readonly<Record<number, number>>
}

const ENTRY = 1 // Whole simulated USDT per seat
const TOTAL = 2 * ENTRY

export class MockDuelPot {
  private readonly a: number
  private readonly b: number
  private funds: MockDuelFunds

  constructor(a: number, b: number) {
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 0 || b < 0 || a === b) {
      throw new RangeError('A duel needs two distinct seat IDs')
    }
    this.a = a
    this.b = b
    this.funds = this.state('locked', 0, 0)
  }

  snapshot(): MockDuelFunds {
    return this.funds
  }

  // Only a server score or clock result can pay a seat. A late leave cannot undo it.
  settle(winner: number | null, reason: NonNullable<DuelState['reason']> | 'abandon'): MockDuelFunds {
    if (this.funds.status !== 'locked') return this.funds

    if ((reason === 'score' || reason === 'time') && (winner === this.a || winner === this.b)) {
      this.funds = this.state('paid', winner === this.a ? TOTAL : 0, winner === this.b ? TOTAL : 0)
    } else {
      this.funds = this.state('refunded', ENTRY, ENTRY)
    }
    return this.funds
  }

  private state(status: MockDuelFunds['status'], a: number, b: number): MockDuelFunds {
    return Object.freeze({
      simulated: true, status, pot: TOTAL - a - b,
      balances: Object.freeze({ [this.a]: a, [this.b]: b }),
    })
  }
}

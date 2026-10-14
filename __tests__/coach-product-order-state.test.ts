/**
 * The CoachProductOrder transition table, exhaustively: every legal edge and
 * every illegal one, so no route can move an order the spec does not allow.
 */
import {
  ORDER_STATUSES,
  canTransition,
  sourcesFor,
  isTerminal,
  acceptanceDays,
  payoutHoldDays,
  type OrderActor,
  type OrderStatus,
} from '@/lib/coach-products/order-state'

const ACTORS: OrderActor[] = ['BUYER', 'COACH', 'ADMIN', 'SYSTEM']

/** The whole legal set, written out by hand from the spec (5.1). */
const LEGAL: [OrderStatus, OrderStatus, OrderActor][] = [
  ['PENDING', 'PAID', 'SYSTEM'],
  ['PENDING', 'CANCELLED', 'SYSTEM'],
  ['PAID', 'DELIVERING', 'COACH'],
  ['PAID', 'REFUNDED', 'ADMIN'],
  ['PAID', 'CANCELLED', 'ADMIN'],
  ['DELIVERING', 'DELIVERED', 'COACH'],
  ['DELIVERING', 'REFUNDED', 'ADMIN'],
  ['DELIVERED', 'ACCEPTED', 'BUYER'],
  ['DELIVERED', 'ACCEPTED', 'SYSTEM'],
  ['DELIVERED', 'DELIVERING', 'BUYER'],
  ['DELIVERED', 'REFUNDED', 'ADMIN'],
  ['ACCEPTED', 'REFUNDED', 'ADMIN'],
]

const key = (from: string, to: string, by: string) => `${from}>${to}@${by}`
const legalKeys = new Set(LEGAL.map(([f, t, b]) => key(f, t, b)))

describe('canTransition', () => {
  it.each(LEGAL)('allows %s -> %s by %s', (from, to, by) => {
    expect(canTransition(from, to, by)).toBe(true)
  })

  it('refuses every other (from, to, actor) combination', () => {
    let refused = 0
    for (const from of ORDER_STATUSES) {
      for (const to of ORDER_STATUSES) {
        for (const by of ACTORS) {
          if (legalKeys.has(key(from, to, by))) continue
          expect({ from, to, by, ok: canTransition(from, to, by) }).toEqual({ from, to, by, ok: false })
          refused += 1
        }
      }
    }
    expect(refused).toBe(ORDER_STATUSES.length * ORDER_STATUSES.length * ACTORS.length - LEGAL.length)
  })

  it('REGRESSION: a coach cannot accept her own delivery, and a buyer cannot mark it delivered', () => {
    expect(canTransition('DELIVERED', 'ACCEPTED', 'COACH')).toBe(false)
    expect(canTransition('DELIVERING', 'DELIVERED', 'BUYER')).toBe(false)
  })

  it('REGRESSION: nobody but an admin can refund', () => {
    for (const by of ['BUYER', 'COACH', 'SYSTEM'] as OrderActor[]) {
      for (const from of ORDER_STATUSES) expect(canTransition(from, 'REFUNDED', by)).toBe(false)
    }
  })
})

describe('sourcesFor / isTerminal', () => {
  it('lists the legal sources for an updateMany WHERE', () => {
    expect(sourcesFor('REFUNDED', 'ADMIN').sort()).toEqual(['ACCEPTED', 'DELIVERED', 'DELIVERING', 'PAID'])
    expect(sourcesFor('ACCEPTED', 'SYSTEM')).toEqual(['DELIVERED'])
    expect(sourcesFor('PAID', 'SYSTEM')).toEqual(['PENDING'])
  })

  it('REFUNDED and CANCELLED are terminal; nothing else is', () => {
    expect(ORDER_STATUSES.filter(isTerminal).sort()).toEqual(['CANCELLED', 'REFUNDED'])
  })
})

/** A partial environment, as the window readers take one. */
const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv

describe('windows', () => {
  it('default to the course values and honour a sane override', () => {
    expect(acceptanceDays(env({}))).toBe(3)
    expect(payoutHoldDays(env({}))).toBe(7)
    expect(acceptanceDays(env({ COACH_PRODUCT_ACCEPTANCE_DAYS: '5' }))).toBe(5)
    expect(payoutHoldDays(env({ COACH_PRODUCT_PAYOUT_HOLD_DAYS: '0' }))).toBe(0)
  })
  it('ignore nonsense rather than strand or rush a payout', () => {
    expect(acceptanceDays(env({ COACH_PRODUCT_ACCEPTANCE_DAYS: 'soon' }))).toBe(3)
    expect(payoutHoldDays(env({ COACH_PRODUCT_PAYOUT_HOLD_DAYS: '-1' }))).toBe(7)
    expect(payoutHoldDays(env({ COACH_PRODUCT_PAYOUT_HOLD_DAYS: '9999' }))).toBe(7)
  })
})

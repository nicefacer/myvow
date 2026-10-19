/**
 * @jest-environment node
 */

/**
 * The payouts object both earnings routes return (money-safety core, Task 13).
 * Every instant is fixed: the window is time-dependent, so a test that read the
 * real clock would pass today and fail on a Thursday afternoon.
 */
export {}

jest.mock('@/lib/prisma', () => ({ prisma: {} }))

/* eslint-disable @typescript-eslint/no-require-imports */
const { buildPayoutsView } = require('@/lib/money/payouts-view') as typeof import('@/lib/money/payouts-view')
/* eslint-enable @typescript-eslint/no-require-imports */

// 2026-10-22 is a Thursday; EDT (UTC-4) is in force, so 20:30Z is 16:30 Eastern.
const INSIDE = new Date('2026-10-22T20:30:00Z')
const OUTSIDE = new Date('2026-10-20T20:30:00Z') // Tuesday
const READY = { ready: true, accountId: 'acct_secret_1', via: 'shop' } as const
const NO_ENV = {} as NodeJS.ProcessEnv

describe('buildPayoutsView', () => {
  it('open window: windowOpen is true and there is no next opening to show', () => {
    const v = buildPayoutsView(READY, [], INSIDE, NO_ENV)
    expect(v.windowOpen).toBe(true)
    // nextWindowOpensAt() would name NEXT week here, so it is withheld.
    expect(v.nextWindowOpensAt).toBeNull()
  })

  it('shut window: windowOpen is false and the next opening is an ISO string', () => {
    const v = buildPayoutsView(READY, [], OUTSIDE, NO_ENV)
    expect(v.windowOpen).toBe(false)
    expect(typeof v.nextWindowOpensAt).toBe('string')
    // The coming Thursday 16:00 Eastern is 20:00Z in October.
    expect(v.nextWindowOpensAt).toBe('2026-10-22T20:00:00.000Z')
    // And it is JSON, not a Date.
    expect(JSON.parse(JSON.stringify(v)).nextWindowOpensAt).toBe('2026-10-22T20:00:00.000Z')
  })

  it('the instant the window closes, the next opening is back', () => {
    // Friday 08:00 Eastern is 12:00Z.
    expect(buildPayoutsView(READY, [], new Date('2026-10-23T11:59:00Z'), NO_ENV).nextWindowOpensAt).toBeNull()
    expect(buildPayoutsView(READY, [], new Date('2026-10-23T12:00:00Z'), NO_ENV).nextWindowOpensAt).toBe('2026-10-29T20:00:00.000Z')
  })

  it('carries the destination, the floor and the history, and never the account id', () => {
    const history = [{ id: 'p1' }]
    const v = buildPayoutsView(READY, history, INSIDE, NO_ENV)
    expect(v).toMatchObject({ ready: true, via: 'shop', minWithdrawalCents: 10_000, history })
    expect(JSON.stringify(v)).not.toContain('acct_')
    expect(buildPayoutsView({ ready: false, via: 'none' }, [], INSIDE, NO_ENV)).toMatchObject({ ready: false, via: 'none' })
  })

  it('follows the env-backed floor and window', () => {
    const env = { SHOP_MIN_WITHDRAWAL_CENTS: '2500', MONEY_WINDOW_OPEN_DAY: 'TUE', MONEY_WINDOW_OPEN_HOUR: '9' } as unknown as NodeJS.ProcessEnv
    expect(buildPayoutsView(READY, [], OUTSIDE, env)).toMatchObject({ minWithdrawalCents: 2_500, windowOpen: true, nextWindowOpensAt: null })
  })
})

/** @jest-environment jsdom */

/**
 * The withdraw control on the Earnings page (money-safety core, Task 13):
 * greyed out off-window with the next opening named, enabled in-window, and
 * every one of the six payout statuses in plain words. No assertion reads the
 * real clock: the window state arrives in the fixture, as it does from the API.
 */
import { render, screen, waitFor } from '@testing-library/react'
import { WalletPanel } from '@/components/wallet/WalletPanel'

const NEXT_OPENING = '2026-10-22T20:00:00.000Z' // Thursday 16:00 Eastern (EDT)

type PayoutsOver = Partial<{
  ready: boolean
  via: 'counselor' | 'shop' | 'none'
  minWithdrawalCents: number
  windowOpen: boolean
  nextWindowOpensAt: string | null
  history: { id: string; amountCents: number; status: string; createdAt: string }[]
}>

/** Stubs /api/wallet with these payouts and renders the panel. */
function mockWallet(over: PayoutsOver = {}, availableCents = 20_000) {
  const body = {
    balance: {
      availableCents,
      pendingCents: 0,
      lifetimeSalesCents: 0,
      refundedCents: 0,
      withdrawnCents: 0,
      adjustedCents: 0,
      spentCents: 0,
      nextAvailableAt: null,
    },
    activity: [],
    metrics: {
      thisMonth: { inCents: 0, outCents: 0, netCents: 0, count: 0 },
      allTime: { inCents: 0, outCents: 0, earnedCents: 0, spentCents: 0, withdrawnCents: 0 },
      byMonth: [],
    },
    payouts: {
      ready: true,
      via: 'shop',
      minWithdrawalCents: 10_000,
      windowOpen: true,
      nextWindowOpensAt: null,
      history: [],
      ...over,
    },
  }
  ;(global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => body }) as Response)
  render(<WalletPanel />)
}

const withdrawButton = () => screen.findByRole('button', { name: /^Withdraw / }) as Promise<HTMLButtonElement>

afterEach(() => {
  jest.restoreAllMocks()
})

/**
 * Make the browser's own zone Tokyo: any DateTimeFormat built without an explicit
 * timeZone formats in Tokyo. Assigning process.env.TZ does not do this under jest
 * (the test's process.env is a copy, and the machine's zone is whatever it is), so
 * the default zone is injected instead. Undone by jest.restoreAllMocks() in afterEach.
 */
function browserZoneIsTokyo() {
  const Real = Intl.DateTimeFormat
  jest
    .spyOn(Intl, 'DateTimeFormat')
    .mockImplementation(((locales?: string | string[], options?: Intl.DateTimeFormatOptions) =>
      new Real(locales, { timeZone: 'Asia/Tokyo', ...options })) as unknown as typeof Intl.DateTimeFormat)
}

describe('the withdraw control and the window', () => {
  it('is enabled when the window is open and the balance clears the minimum', async () => {
    mockWallet({ windowOpen: true, nextWindowOpensAt: null })
    const button = await withdrawButton()
    expect(button.disabled).toBe(false)
    expect(screen.queryByText(/opens/i)).toBeNull()
  })

  it('is disabled when the window is shut, and names the next opening', async () => {
    // A browser 13 hours ahead of Eastern, so the wall clock below can only come out as
    // 4:00 PM EDT if the formatter honours the withdrawal zone. In an Eastern browser the
    // browser's zone would give the same answer and prove nothing.
    browserZoneIsTokyo()
    mockWallet({ windowOpen: false, nextWindowOpensAt: NEXT_OPENING })
    const button = await withdrawButton()
    expect(button.disabled).toBe(true)
    // Tokyo would read this instant as Friday, October 23 at 5:00 AM JST.
    expect(screen.getByText(/Withdrawals open Thursday, October 22 at 4:00\s*PM EDT/)).toBeTruthy()
    expect(screen.queryByText(/October 23|JST/)).toBeNull()
  })

  it('says why as well when the window is shut and the balance is short', async () => {
    mockWallet({ windowOpen: false, nextWindowOpensAt: NEXT_OPENING }, 5_000)
    expect((await withdrawButton()).disabled).toBe(true)
    expect(screen.getByText(/Withdrawals open Thursday/)).toBeTruthy()
    expect(screen.getByText(/Withdrawals start at \$100/)).toBeTruthy()
  })

  it('stays disabled below the minimum even when the window is open', async () => {
    mockWallet({ windowOpen: true }, 5_000)
    expect((await withdrawButton()).disabled).toBe(true)
    expect(screen.getByText(/Withdrawals start at \$100/)).toBeTruthy()
  })

  it('never shows an opening time while the window is open, even if the payload carries one', async () => {
    // A hostile or stale payload: next week's opening alongside windowOpen true.
    mockWallet({ windowOpen: true, nextWindowOpensAt: '2026-10-29T20:00:00.000Z' })
    const button = await withdrawButton()
    expect(button.disabled).toBe(false)
    expect(screen.queryByText(/October 29/)).toBeNull()
    expect(screen.queryByText(/Withdrawals open/)).toBeNull()
  })

  it('says the window is shut even if no opening time arrived', async () => {
    mockWallet({ windowOpen: false, nextWindowOpensAt: null })
    expect((await withdrawButton()).disabled).toBe(true)
    expect(screen.getByText(/Withdrawals are closed right now/)).toBeTruthy()
  })

  it('keeps the payout setup flow untouched when there is no payout account', async () => {
    mockWallet({ ready: false, via: 'none', windowOpen: false, nextWindowOpensAt: NEXT_OPENING })
    expect(await screen.findByRole('button', { name: 'Set up payouts' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Withdraw / })).toBeNull()
  })
})

describe('the six payout statuses', () => {
  const statuses = ['REQUESTED', 'VERIFIED', 'AUTHORISED', 'PAID', 'FAILED', 'REJECTED']
  const history = statuses.map((status, i) => ({ id: `p${i}`, amountCents: 10_000 + i, status, createdAt: '2026-10-01T12:00:00.000Z' }))

  async function renderHistory() {
    mockWallet({ history })
    await withdrawButton()
    const rows = screen.getAllByRole('listitem')
    return Object.fromEntries(statuses.map((s, i) => [s, rows[i].textContent ?? '']))
  }

  it('renders none of them as a raw enum', async () => {
    const rows = await renderHistory()
    for (const status of statuses) expect(rows[status]).not.toContain(status)
  })

  it('gives each of them different words', async () => {
    const rows = await renderHistory()
    const words = statuses.map((s) => rows[s].replace(/^.*?\$[\d,.]+/, '').trim())
    expect(new Set(words).size).toBe(6)
  })

  it('tells waiting for Friday apart from refused', async () => {
    const rows = await renderHistory()
    expect(rows.AUTHORISED).toMatch(/Friday/)
    expect(rows.AUTHORISED).not.toMatch(/returned|declined/i)
    expect(rows.REJECTED).toMatch(/declined/i)
    expect(rows.REJECTED).not.toMatch(/Friday/)
  })

  it('says the money is back in the balance for FAILED and REJECTED, and only for those', async () => {
    const rows = await renderHistory()
    expect(rows.FAILED).toMatch(/returned to your balance/)
    expect(rows.REJECTED).toMatch(/returned to your balance/)
    for (const s of ['REQUESTED', 'VERIFIED', 'AUTHORISED', 'PAID']) expect(rows[s]).not.toMatch(/returned/)
  })

  it('says PAID was sent', async () => {
    expect((await renderHistory()).PAID).toMatch(/sent/)
  })

  it('does not blank a status it does not know', async () => {
    mockWallet({ history: [{ id: 'x', amountCents: 10_000, status: 'SOMETHING_NEW', createdAt: '2026-10-01T12:00:00.000Z' }] })
    await withdrawButton()
    // The positive: the fallback words are there, not merely the enum absent.
    await waitFor(() => expect(screen.getAllByRole('listitem')[0].textContent).toMatch(/in progress/))
    expect(screen.getAllByRole('listitem')[0].textContent).not.toContain('SOMETHING_NEW')
  })
})

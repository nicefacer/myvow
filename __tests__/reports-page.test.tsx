/**
 * The Reports page draws what /api/reports?type=overview gives it, and the
 * endpoint gives an administrator and a granted staff member two different
 * shapes: the grantee gets the head counts and no revenue at all. The page has
 * to be right for both -- a grantee must not be shown a "$0.00" revenue card, a
 * "No revenue data yet" chart or a "No payments yet" list, each of which reads as
 * a fact about the business when it is really an absence of permission.
 */
jest.mock('@/components/identity/RevealMemberIdentity', () => ({
  RevealMemberIdentity: () => <span>member identity</span>,
}))

import { render, screen, waitFor } from '@testing-library/react'
import ReportsPage from '@/app/admin/reports/page'

const GRANTEE_BODY = { overview: { users: 42, volunteers: 7 } }

const ADMIN_BODY = {
  overview: {
    subscriptions: { total: 1500, count: 12 },
    orders: { total: 800, count: 5 },
    users: 42,
    volunteers: 7,
  },
  recentPayments: [
    { id: 'p1', user: { id: 'u1' }, amount: 25, paymentMethod: 'CARD', createdAt: '2026-10-01T00:00:00Z' },
  ],
  monthlyRevenue: [{ month: '2026-09-01T00:00:00Z', total: 100, count: 2 }],
}

function serve(body: unknown) {
  global.fetch = jest.fn(async () => ({ json: async () => body })) as unknown as typeof fetch
}

describe('the Reports page for a granted staff member', () => {
  beforeEach(() => serve(GRANTEE_BODY))

  it('shows the head counts', async () => {
    render(<ReportsPage />)
    expect(await screen.findByText('Total Users')).toBeInTheDocument()
    expect(screen.getByText('42')).toBeInTheDocument()
    expect(screen.getByText('Volunteers')).toBeInTheDocument()
    expect(screen.getByText('7')).toBeInTheDocument()
  })

  it('draws no revenue card, chart or payment list, and no empty stand-in for one', async () => {
    render(<ReportsPage />)
    await screen.findByText('Total Users')
    for (const text of [
      'ChatRestore Revenue',
      'Shop Revenue',
      /Monthly ChatRestore Revenue/,
      'Recent Payments',
      'No revenue data yet',
      'No payments yet',
    ]) {
      expect(screen.queryByText(text)).not.toBeInTheDocument()
    }
  })
})

describe('the Reports page for an administrator', () => {
  beforeEach(() => serve(ADMIN_BODY))

  it('still shows revenue, the monthly series and recent payments', async () => {
    render(<ReportsPage />)
    expect(await screen.findByText('ChatRestore Revenue')).toBeInTheDocument()
    expect(screen.getByText('Shop Revenue')).toBeInTheDocument()
    expect(screen.getByText(/Monthly ChatRestore Revenue/)).toBeInTheDocument()
    expect(screen.getByText('Recent Payments')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('member identity')).toBeInTheDocument())
  })
})

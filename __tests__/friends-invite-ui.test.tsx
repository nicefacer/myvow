import { render, screen, waitFor, fireEvent } from '@testing-library/react'

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href, ...rest }: any) => <a href={href} {...rest}>{children}</a>,
}))

import { FriendsHub } from '@/components/friends/FriendsHub'

const REFERRAL_URL = 'https://myvow.app/r/abc123'

function mockFetch() {
  global.fetch = jest.fn((input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    if (url.includes('/api/friends/referral')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          url: REFERRAL_URL,
          clicks: 3,
          conversions: 1,
          reward: {
            paidReferralCount: 1,
            rewardsGranted: 0,
            progressCurrent: 1,
            progressNeeded: 10,
            compUntil: null,
            compActive: false,
          },
        }),
      }) as any
    }
    if (url.includes('/api/friends/invited-by')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ invitedBy: { id: 'u_inviter', name: 'Grace Hope' } }),
      }) as any
    }
    if (url.includes('/api/friends/feed')) {
      return Promise.resolve({ ok: true, json: async () => ({ posts: [] }) }) as any
    }
    return Promise.resolve({ ok: true, json: async () => ({}) }) as any
  }) as any
}

describe('FriendsHub Invite tab', () => {
  beforeEach(() => {
    mockFetch()
  })

  it('shows "Invited by <name>" and still renders the invite link/text', async () => {
    render(<FriendsHub basePath="/client/dashboard/friends" currentUserId="u1" />)

    fireEvent.click(screen.getByRole('button', { name: /Invite/i }))

    await waitFor(() => expect(screen.getByText(REFERRAL_URL)).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('Invited by Grace Hope')).toBeInTheDocument())

    expect(screen.getByText(/Share your invite link/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /From contacts/i })).toBeInTheDocument()
  })

  it('renders nothing extra when there is no inviter', async () => {
    global.fetch = jest.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/api/friends/referral')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            url: REFERRAL_URL,
            clicks: 0,
            conversions: 0,
            reward: {
              paidReferralCount: 0,
              rewardsGranted: 0,
              progressCurrent: 0,
              progressNeeded: 10,
              compUntil: null,
              compActive: false,
            },
          }),
        }) as any
      }
      if (url.includes('/api/friends/invited-by')) {
        return Promise.resolve({ ok: true, json: async () => ({ invitedBy: null }) }) as any
      }
      return Promise.resolve({ ok: true, json: async () => ({}) }) as any
    }) as any

    render(<FriendsHub basePath="/client/dashboard/friends" currentUserId="u1" />)
    fireEvent.click(screen.getByRole('button', { name: /Invite/i }))

    await waitFor(() => expect(screen.getByText(REFERRAL_URL)).toBeInTheDocument())
    expect(screen.queryByText(/Invited by/)).not.toBeInTheDocument()
  })
})

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NotificationBell } from '@/components/notifications/NotificationBell'

const feed = (over: Partial<{ unreadCount: number; alertCount: number; notifications: unknown[] }> = {}) => ({
  ok: true,
  json: async () => ({
    unreadCount: 2,
    alertCount: 1,
    notifications: [
      {
        id: 'n1',
        category: 'bookings',
        severity: 'ACTION',
        title: 'New booking request',
        message: 'A client requested a session.',
        link: '/coach/provider-dashboard/schedule',
        isRead: false,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'n2',
        category: 'chat',
        severity: 'INFO',
        title: 'New message',
        message: 'You have a new message waiting.',
        link: 'https://evil.example',
        isRead: false,
        createdAt: new Date().toISOString(),
      },
    ],
    ...over,
  }),
})

describe('NotificationBell (Slice 25b)', () => {
  afterEach(() => jest.restoreAllMocks())

  it('shows the unread count and flags alerts in the accessible name', async () => {
    global.fetch = jest.fn().mockResolvedValue(feed()) as unknown as typeof fetch
    render(<NotificationBell centerHref="/coach/provider-dashboard/notifications" />)
    await waitFor(() => expect(screen.getByTestId('bell-badge')).toHaveTextContent('2'))
    expect(screen.getByRole('button', { name: /2 unread, 1 need attention/ })).toBeInTheDocument()
    expect((global.fetch as jest.Mock).mock.calls[0][0]).toBe('/api/notifications?limit=8')
  })

  it('caps the badge at 99+', async () => {
    global.fetch = jest.fn().mockResolvedValue(feed({ unreadCount: 250 })) as unknown as typeof fetch
    render(<NotificationBell centerHref="/x" />)
    await waitFor(() => expect(screen.getByTestId('bell-badge')).toHaveTextContent('99+'))
  })

  it('opens a panel with same-site links only and a link to the full centre', async () => {
    global.fetch = jest.fn().mockResolvedValue(feed()) as unknown as typeof fetch
    render(<NotificationBell centerHref="/coach/provider-dashboard/notifications" />)
    await waitFor(() => expect(screen.getByTestId('bell-badge')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /notifications/i }))
    const booking = screen.getByText('New booking request').closest('a')
    expect(booking).toHaveAttribute('href', '/coach/provider-dashboard/schedule')
    // The off-site link is not followed: rendered as a button, not an anchor.
    expect(screen.getByText('New message').closest('a')).toBeNull()
    expect(screen.getByRole('link', { name: 'View all notifications' })).toHaveAttribute(
      'href',
      '/coach/provider-dashboard/notifications'
    )
  })

  it('marks everything read with one PUT and clears the badge', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce(feed()).mockResolvedValue({ ok: true, json: async () => ({}) })
    global.fetch = fetchMock as unknown as typeof fetch
    render(<NotificationBell centerHref="/x" />)
    await waitFor(() => expect(screen.getByTestId('bell-badge')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: /notifications/i }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /mark all read/i }))
    })
    const put = fetchMock.mock.calls.find((c) => c[1]?.method === 'PUT')
    expect(JSON.parse(put![1].body)).toEqual({ markAllRead: true })
    expect(screen.queryByTestId('bell-badge')).toBeNull()
  })

  it('keeps rendering when the feed cannot be loaded', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch
    render(<NotificationBell centerHref="/x" />)
    await waitFor(() => expect(global.fetch).toHaveBeenCalled())
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument()
    expect(screen.queryByTestId('bell-badge')).toBeNull()
  })
})

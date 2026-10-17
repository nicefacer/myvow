import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NotificationCenter } from '@/components/notifications/NotificationCenter'

const page = (rows: unknown[], over: Record<string, unknown> = {}) => ({
  ok: true,
  json: async () => ({ notifications: rows, unreadCount: 3, alertCount: 1, unreadByCategory: { bookings: 2 }, nextCursor: null, ...over }),
})

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  category: 'bookings',
  severity: 'INFO',
  title: `Title ${id}`,
  message: 'Body',
  link: '/coach/provider-dashboard/schedule',
  isRead: false,
  createdAt: new Date().toISOString(),
  ...over,
})

describe('NotificationCenter (Slice 25b)', () => {
  afterEach(() => jest.restoreAllMocks())

  it('loads the feed and offers only the role\'s categories', async () => {
    global.fetch = jest.fn().mockResolvedValue(page([row('1')])) as unknown as typeof fetch
    render(<NotificationCenter role="MEMBER" settingsHref="/client/dashboard/settings" />)
    await waitFor(() => expect(screen.getByText('Title 1')).toBeInTheDocument())
    const options = Array.from((screen.getByLabelText('Category') as HTMLSelectElement).options).map((o) => o.value)
    expect(options).toContain('bookings')
    expect(options).not.toContain('sales')
    expect(options).not.toContain('admin')
    expect(screen.getByRole('link', { name: 'settings' })).toHaveAttribute('href', '/client/dashboard/settings')
  })

  it('asks the API for alerts only on the Needs attention tab', async () => {
    const fetchMock = jest.fn().mockResolvedValue(page([]))
    global.fetch = fetchMock as unknown as typeof fetch
    render(<NotificationCenter role="COACH" settingsHref="/s" />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('tab', { name: /needs attention/i }))
    await waitFor(() => expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('alerts=true'))).toBe(true))
    expect(await screen.findByText('Nothing needs your attention right now.')).toBeInTheDocument()
  })

  it('filters by category through the query string', async () => {
    const fetchMock = jest.fn().mockResolvedValue(page([]))
    global.fetch = fetchMock as unknown as typeof fetch
    render(<NotificationCenter role="COACH" settingsHref="/s" />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'store' } })
    await waitFor(() => expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('category=store'))).toBe(true))
  })

  it('shows an error instead of crashing when the feed fails', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, json: async () => ({}) }) as unknown as typeof fetch
    render(<NotificationCenter role="COACH" settingsHref="/s" />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your notifications')
  })

  it('pages with the cursor', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(page([row('1')], { nextCursor: '1' }))
      .mockResolvedValueOnce(page([row('2')]))
    global.fetch = fetchMock as unknown as typeof fetch
    render(<NotificationCenter role="COACH" settingsHref="/s" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(screen.getByText('Title 2')).toBeInTheDocument())
    expect(String(fetchMock.mock.calls[1][0])).toContain('cursor=1')
    expect(screen.getByText('Title 1')).toBeInTheDocument()
  })
})

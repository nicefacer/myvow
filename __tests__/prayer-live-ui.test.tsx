import { render, screen, waitFor, fireEvent } from '@testing-library/react'

// Never load the real LiveKit client in jsdom.
jest.mock('@livekit/components-react', () => ({
  LiveKitRoom: ({ serverUrl, token, children }: any) => (
    <div data-testid="stub-livekit-room" data-url={serverUrl} data-token={token}>
      {children}
    </div>
  ),
  VideoConference: () => <div>stub-video-conference</div>,
}))
jest.mock('@livekit/components-styles', () => ({}), { virtual: true })

jest.mock('@/components/plans/FeatureLock', () => ({
  FeatureLock: ({ children }: any) => <>{children}</>,
}))

import { PrayerCirclesHub } from '@/components/prayer-circles/PrayerCirclesHub'

const DAY = 24 * 60 * 60 * 1000
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString()

type Detail = Partial<{
  isLeader: boolean
  memberCount: number
  sessions: Array<{ id: string; scheduledAt: string; status: string }>
  posts: Array<{ id: string; content: string; createdAt: string; authorFirstName: string }>
}>

function mockApi(detail: Detail, tokenResponse: { status: number; body?: unknown } = { status: 200, body: { url: 'wss://lk.test', token: 'jwt-token' } }) {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString()
    calls.push({ url, init })
    const res = (status: number, body: unknown) =>
      Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body }) as any
    if (url.endsWith('/token')) return res(tokenResponse.status, tokenResponse.body ?? { error: 'x' })
    if (url.endsWith('/sessions') && init?.method === 'POST') return res(201, { session: { id: 's-new' } })
    if (url.endsWith('/invite') && init?.method === 'POST') return res(200, { ok: true })
    if (url.endsWith('/start') || url.endsWith('/end')) return res(200, { session: {} })
    if (url.includes('/api/friends/discover')) return res(200, { people: [{ id: 'friend-1', firstName: 'Ruth' }] })
    if (url === '/api/prayer-circles') {
      return res(200, {
        circles: [{ id: 'c1', name: 'Morning Circle', description: 'desc', leaderName: 'Grace', memberCount: detail.memberCount ?? 5, isMember: true }],
      })
    }
    if (url === '/api/prayer-circles/c1') {
      return res(200, {
        circle: {
          id: 'c1',
          name: 'Morning Circle',
          description: 'desc',
          leaderName: 'Grace',
          isLeader: false,
          memberCount: 5,
          memberCap: 100,
          sessions: [],
          posts: [],
          ...detail,
        },
      })
    }
    return res(200, {})
  }) as any
  return calls
}

async function openCircle() {
  render(<PrayerCirclesHub currentPlan={'MIRACLE' as any} />)
  fireEvent.click(await screen.findByRole('button', { name: /open circle/i }))
  await screen.findByRole('heading', { name: 'Morning Circle' })
}

describe('Prayer circle live UI', () => {
  it('shows no Join live control when no session is LIVE', async () => {
    mockApi({ sessions: [{ id: 's1', scheduledAt: iso(DAY), status: 'SCHEDULED' }] })
    await openCircle()
    expect(screen.queryByRole('button', { name: /join live/i })).toBeNull()
  })

  it('shows Join live for a LIVE session and mounts the (stubbed) room on a 200 token', async () => {
    const calls = mockApi({ sessions: [{ id: 's1', scheduledAt: iso(-60_000), status: 'LIVE' }] })
    await openCircle()
    fireEvent.click(screen.getByRole('button', { name: /join live/i }))
    const room = await screen.findByTestId('stub-livekit-room')
    expect(room.getAttribute('data-url')).toBe('wss://lk.test')
    expect(room.getAttribute('data-token')).toBe('jwt-token')
    expect(calls.some((c) => c.url === '/api/prayer-circles/c1/sessions/s1/token')).toBe(true)

    // Leave returns to the circle view.
    fireEvent.click(screen.getByRole('button', { name: /leave/i }))
    await waitFor(() => expect(screen.queryByTestId('stub-livekit-room')).toBeNull())
    expect(screen.getByRole('button', { name: /join live/i })).toBeTruthy()
  })

  it('shows a disabled "not configured" control when the token route returns 503', async () => {
    mockApi({ sessions: [{ id: 's1', scheduledAt: iso(-60_000), status: 'LIVE' }] }, { status: 503, body: { error: 'Live video is not configured' } })
    await openCircle()
    fireEvent.click(screen.getByRole('button', { name: /join live/i }))
    const btn = await screen.findByRole('button', { name: /live video is not configured/i })
    expect((btn as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByTestId('stub-livekit-room')).toBeNull()
  })

  it('shows a retryable error (not a crash) when the token route fails otherwise', async () => {
    mockApi({ sessions: [{ id: 's1', scheduledAt: iso(-60_000), status: 'LIVE' }] }, { status: 404 })
    await openCircle()
    fireEvent.click(screen.getByRole('button', { name: /join live/i }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('button', { name: /join live/i })).toBeTruthy()
  })

  it('shows the schedule form to the leader only, and POSTs scheduledAt', async () => {
    const calls = mockApi({ isLeader: true })
    await openCircle()
    const input = screen.getByLabelText(/schedule a live session/i) as HTMLInputElement
    const future = new Date(Date.now() + 2 * DAY)
    const local = new Date(future.getTime() - future.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
    fireEvent.change(input, { target: { value: local } })
    fireEvent.click(screen.getByRole('button', { name: /^schedule$/i }))
    await waitFor(() => expect(calls.some((c) => c.url === '/api/prayer-circles/c1/sessions' && c.init?.method === 'POST')).toBe(true))
    const post = calls.find((c) => c.url === '/api/prayer-circles/c1/sessions' && c.init?.method === 'POST')!
    const body = JSON.parse(String(post.init!.body))
    expect(new Date(body.scheduledAt).getTime()).toBe(new Date(local).getTime())
  })

  it('rejects a past time client-side with a validation error', async () => {
    const calls = mockApi({ isLeader: true })
    await openCircle()
    const input = screen.getByLabelText(/schedule a live session/i) as HTMLInputElement
    fireEvent.change(input, { target: { value: '2020-01-01T10:00' } })
    fireEvent.click(screen.getByRole('button', { name: /^schedule$/i }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(calls.some((c) => c.url.endsWith('/sessions') && c.init?.method === 'POST')).toBe(false)
  })

  it('surfaces the API validation error from the schedule POST', async () => {
    mockApi({ isLeader: true })
    const base = global.fetch as jest.Mock
    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.endsWith('/sessions') && init?.method === 'POST') {
        return Promise.resolve({ ok: false, status: 400, json: async () => ({ error: 'A valid scheduledAt is required.' }) }) as any
      }
      return base(input, init)
    }) as any
    await openCircle()
    const input = screen.getByLabelText(/schedule a live session/i) as HTMLInputElement
    const future = new Date(Date.now() + 2 * DAY)
    fireEvent.change(input, { target: { value: new Date(future.getTime() - future.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) } })
    fireEvent.click(screen.getByRole('button', { name: /^schedule$/i }))
    expect(await screen.findByText(/a valid scheduledat is required/i)).toBeTruthy()
  })

  it('does not show the schedule form to a non-leader', async () => {
    mockApi({ isLeader: false })
    await openCircle()
    expect(screen.queryByLabelText(/schedule a live session/i)).toBeNull()
  })

  it('lets the leader Start a SCHEDULED session and End a LIVE one', async () => {
    const calls = mockApi({
      isLeader: true,
      sessions: [
        { id: 'sA', scheduledAt: iso(DAY), status: 'SCHEDULED' },
        { id: 'sB', scheduledAt: iso(-60_000), status: 'LIVE' },
      ],
    })
    await openCircle()
    fireEvent.click(screen.getByRole('button', { name: /start session/i }))
    await waitFor(() => expect(calls.some((c) => c.url === '/api/prayer-circles/c1/sessions/sA/start' && c.init?.method === 'POST')).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: /end session/i }))
    await waitFor(() => expect(calls.some((c) => c.url === '/api/prayer-circles/c1/sessions/sB/end' && c.init?.method === 'POST')).toBe(true))
  })

  it('invites a friend via the invite route', async () => {
    const calls = mockApi({})
    await openCircle()
    fireEvent.click(screen.getByRole('button', { name: /invite a friend/i }))
    await screen.findByRole('option', { name: 'Ruth' })
    fireEvent.change(screen.getByLabelText(/friend to invite/i), { target: { value: 'friend-1' } })
    fireEvent.click(screen.getByRole('button', { name: /send invite/i }))
    expect(await screen.findByText(/invitation sent/i)).toBeTruthy()
    const inv = calls.find((c) => c.url === '/api/prayer-circles/c1/invite')!
    expect(JSON.parse(String(inv.init!.body))).toEqual({ userId: 'friend-1' })
  })

  it('renders the 30-day feed (recent sessions + posts) and omits older items', async () => {
    mockApi({
      sessions: [
        { id: 's1', scheduledAt: iso(-3 * DAY), status: 'ENDED' },
        { id: 's2', scheduledAt: iso(-60 * DAY), status: 'ENDED' },
      ],
      posts: [
        { id: 'p1', content: 'Pray for my family', createdAt: iso(-1 * DAY), authorFirstName: 'Naomi' },
        { id: 'p2', content: 'Ancient request', createdAt: iso(-45 * DAY), authorFirstName: 'Old' },
      ],
    })
    await openCircle()
    expect(screen.getByText('Pray for my family')).toBeTruthy()
    expect(screen.getByText(/live session held/i)).toBeTruthy()
    expect(screen.queryByText('Ancient request')).toBeNull()
    expect(screen.getAllByText(/live session held/i)).toHaveLength(1)
  })

  it('shows the member count and the full state at 100', async () => {
    mockApi({ memberCount: 100 })
    await openCircle()
    const count = screen.getByTestId('member-count')
    expect(count.textContent).toMatch(/100 \/ 100 members/)
    expect(count.textContent).toMatch(/Full \(100\)/)
    expect(screen.queryByRole('button', { name: /invite a friend/i })).toBeNull()
  })

  it('does not show the full state below the cap', async () => {
    mockApi({ memberCount: 42 })
    await openCircle()
    const count = screen.getByTestId('member-count')
    expect(count.textContent).toMatch(/42 \/ 100 members/)
    expect(count.textContent).not.toMatch(/Full/)
  })
})

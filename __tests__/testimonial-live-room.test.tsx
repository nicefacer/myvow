/** @jest-environment jsdom */
import { render, screen, waitFor, fireEvent } from '@testing-library/react'

// Never load the real LiveKit client in jsdom.
jest.mock('@livekit/components-react', () => ({
  LiveKitRoom: ({ serverUrl, token, video, audio, onDisconnected, children }: any) => (
    <div
      data-testid="stub-livekit-room"
      data-url={serverUrl}
      data-token={token}
      data-video={String(video)}
      data-audio={String(audio)}
    >
      <button onClick={() => onDisconnected?.()}>simulate-disconnect</button>
      {children}
    </div>
  ),
  VideoConference: () => <div>stub-video-conference</div>,
}))
jest.mock('@livekit/components-styles', () => ({}), { virtual: true })

import TestimonialLiveRoom from '@/components/testimonials/TestimonialLiveRoom'
import { GoLiveTestimonial } from '@/components/testimonials/GoLiveTestimonial'

type Call = { url: string; init?: RequestInit }

function mockApi(
  opts: {
    token?: { status: number; body?: unknown }
    invited?: Array<{ id: string; title: string | null; status: string }>
    hosted?: Array<{ id: string; title: string | null; status: string }>
  } = {},
) {
  // Stateful hosted list: /start makes a session LIVE, /end ends it.
  let hosted = opts.hosted ?? []
  const calls: Call[] = []
  const token = opts.token ?? { status: 200, body: { url: 'wss://lk.test', token: 'jwt-token' } }
  global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString()
    calls.push({ url, init })
    const res = (status: number, body: unknown) =>
      Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body }) as any
    if (url.endsWith('/token')) return res(token.status, token.body ?? { error: 'x' })
    if (url === '/api/testimonials/live' && init?.method === 'POST') return res(201, { session: { id: 'ts-1' } })
    if (url === '/api/testimonials/live') return res(200, { hosted, invited: opts.invited ?? [] })
    if (url.endsWith('/start')) {
      hosted = [{ id: 'ts-1', title: null, status: 'LIVE' }]
      return res(200, { session: { id: 'ts-1', status: 'LIVE' } })
    }
    if (url.endsWith('/end')) {
      hosted = []
      return res(200, { session: { id: 'ts-1', status: 'ENDED' } })
    }
    if (url.endsWith('/invite') && init?.method === 'POST') return res(200, { ok: true })
    if (url === '/api/testimonials/live/friends') return res(200, { friends: [{ id: 'friend-1', displayName: 'Ruth' }] })
    return res(200, {})
  }) as any
  return calls
}

describe('TestimonialLiveRoom', () => {
  it('fetches the token and renders the (stubbed) LiveKit room, host publishes', async () => {
    const calls = mockApi()
    render(<TestimonialLiveRoom sessionId="ts-1" isHost onLeave={() => {}} />)
    const room = await screen.findByTestId('stub-livekit-room')
    expect(room.getAttribute('data-url')).toBe('wss://lk.test')
    expect(room.getAttribute('data-token')).toBe('jwt-token')
    expect(room.getAttribute('data-video')).toBe('true')
    expect(calls.some((c) => c.url === '/api/testimonials/live/ts-1/token')).toBe(true)
  })

  it('a watcher does not publish', async () => {
    mockApi()
    render(<TestimonialLiveRoom sessionId="ts-1" onLeave={() => {}} />)
    const room = await screen.findByTestId('stub-livekit-room')
    expect(room.getAttribute('data-video')).toBe('false')
    expect(room.getAttribute('data-audio')).toBe('false')
  })

  it('shows a graceful message on a 503 (video not configured)', async () => {
    mockApi({ token: { status: 503, body: { error: 'Live video is not configured' } } })
    render(<TestimonialLiveRoom sessionId="ts-1" onLeave={() => {}} />)
    expect(await screen.findByText(/live video isn't available right now/i)).toBeTruthy()
    expect(screen.queryByTestId('stub-livekit-room')).toBeNull()
  })

  it('shows "This session isn\'t live." on a 404', async () => {
    mockApi({ token: { status: 404 } })
    render(<TestimonialLiveRoom sessionId="ts-1" onLeave={() => {}} />)
    expect(await screen.findByText(/this session isn't live/i)).toBeTruthy()
    expect(screen.queryByTestId('stub-livekit-room')).toBeNull()
  })

  it('calls onLeave when Leave is clicked', async () => {
    mockApi()
    const onLeave = jest.fn()
    render(<TestimonialLiveRoom sessionId="ts-1" onLeave={onLeave} />)
    await screen.findByTestId('stub-livekit-room')
    fireEvent.click(screen.getByRole('button', { name: /leave/i }))
    expect(onLeave).toHaveBeenCalled()
  })
})

describe('GoLiveTestimonial', () => {
  it('POSTs schedule then start, then mounts the host room', async () => {
    const calls = mockApi()
    render(<GoLiveTestimonial />)
    fireEvent.click(await screen.findByRole('button', { name: /record a live testimonial/i }))
    await screen.findByTestId('stub-livekit-room')

    const posts = calls.filter((c) => c.init?.method === 'POST').map((c) => c.url)
    expect(posts.slice(0, 2)).toEqual(['/api/testimonials/live', '/api/testimonials/live/ts-1/start'])
    expect(calls.some((c) => c.url === '/api/testimonials/live/ts-1/token')).toBe(true)
  })

  it('sends recordRequested: true when "Record this testimony" is checked', async () => {
    const calls = mockApi()
    render(<GoLiveTestimonial />)
    const box = (await screen.findByLabelText(/record this testimony/i)) as HTMLInputElement
    expect(box.checked).toBe(false)
    expect(screen.getByText(/your recording becomes a testimonial after review/i)).toBeTruthy()
    fireEvent.click(box)
    fireEvent.click(screen.getByRole('button', { name: /record a live testimonial/i }))
    await screen.findByTestId('stub-livekit-room')
    const sched = calls.find((c) => c.url === '/api/testimonials/live' && c.init?.method === 'POST')!
    expect(JSON.parse(String(sched.init!.body))).toEqual({ recordRequested: true })
  })

  it('sends recordRequested: false when the box is left unchecked', async () => {
    const calls = mockApi()
    render(<GoLiveTestimonial />)
    fireEvent.click(await screen.findByRole('button', { name: /record a live testimonial/i }))
    await screen.findByTestId('stub-livekit-room')
    const sched = calls.find((c) => c.url === '/api/testimonials/live' && c.init?.method === 'POST')!
    expect(JSON.parse(String(sched.init!.body))).toEqual({ recordRequested: false })
  })

  it('includes coachProfileId in the schedule body for a coach storefront session', async () => {
    const calls = mockApi()
    render(<GoLiveTestimonial coachProfileId="cp-1" />)
    fireEvent.click(await screen.findByRole('button', { name: /record a live testimonial/i }))
    await screen.findByTestId('stub-livekit-room')
    const sched = calls.find((c) => c.url === '/api/testimonials/live' && c.init?.method === 'POST')!
    expect(JSON.parse(String(sched.init!.body))).toEqual({ recordRequested: false, coachProfileId: 'cp-1' })
  })

  it('invites a friend via the invite route with { userId }', async () => {
    const calls = mockApi()
    render(<GoLiveTestimonial />)
    fireEvent.click(await screen.findByRole('button', { name: /record a live testimonial/i }))
    await screen.findByTestId('stub-livekit-room')

    fireEvent.click(screen.getByRole('button', { name: /invite a friend/i }))
    await screen.findByRole('option', { name: 'Ruth' })
    fireEvent.change(screen.getByLabelText(/friend to invite/i), { target: { value: 'friend-1' } })
    fireEvent.click(screen.getByRole('button', { name: /send invite/i }))
    expect(await screen.findByText(/invitation sent/i)).toBeTruthy()
    expect(calls.some((c) => c.url === '/api/testimonials/live/friends')).toBe(true)
    expect(calls.some((c) => c.url.includes('/api/friends/discover'))).toBe(false)
    const inv = calls.find((c) => c.url === '/api/testimonials/live/ts-1/invite')!
    expect(inv.init!.method).toBe('POST')
    expect(JSON.parse(String(inv.init!.body))).toEqual({ userId: 'friend-1' })
  })

  it('ends the session on End and returns to the entry', async () => {
    const calls = mockApi()
    render(<GoLiveTestimonial />)
    fireEvent.click(await screen.findByRole('button', { name: /record a live testimonial/i }))
    await screen.findByTestId('stub-livekit-room')
    fireEvent.click(screen.getByRole('button', { name: /end session/i }))
    await waitFor(() =>
      expect(calls.some((c) => c.url === '/api/testimonials/live/ts-1/end' && c.init?.method === 'POST')).toBe(true),
    )
    expect(await screen.findByRole('button', { name: /record a live testimonial/i })).toBeTruthy()
  })

  it('shows an error and no room when schedule fails', async () => {
    mockApi()
    const base = global.fetch as jest.Mock
    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url === '/api/testimonials/live' && init?.method === 'POST') {
        return Promise.resolve({ ok: false, status: 404, json: async () => ({ error: 'Not found' }) }) as any
      }
      return base(input, init)
    }) as any
    render(<GoLiveTestimonial />)
    fireEvent.click(await screen.findByRole('button', { name: /record a live testimonial/i }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.queryByTestId('stub-livekit-room')).toBeNull()
  })

  it('lets an invitee watch a LIVE session they were invited to', async () => {
    const calls = mockApi({ invited: [{ id: 'ts-9', title: 'Hannah story', status: 'LIVE' }] })
    render(<GoLiveTestimonial />)
    fireEvent.click(await screen.findByRole('button', { name: /watch/i }))
    const room = await screen.findByTestId('stub-livekit-room')
    expect(room.getAttribute('data-video')).toBe('false')
    expect(calls.some((c) => c.url === '/api/testimonials/live/ts-9/token')).toBe(true)
  })

  it('a host disconnect only closes the view (no POST /end) and offers Rejoin', async () => {
    const calls = mockApi()
    render(<GoLiveTestimonial />)
    fireEvent.click(await screen.findByRole('button', { name: /record a live testimonial/i }))
    await screen.findByTestId('stub-livekit-room')

    fireEvent.click(screen.getByRole('button', { name: /simulate-disconnect/i }))
    await waitFor(() => expect(screen.queryByTestId('stub-livekit-room')).toBeNull())
    expect(await screen.findByRole('button', { name: /rejoin/i })).toBeTruthy()
    expect(calls.some((c) => c.url.endsWith('/end'))).toBe(false)
  })

  it('Leave in the host room does not end the session either', async () => {
    const calls = mockApi()
    render(<GoLiveTestimonial />)
    fireEvent.click(await screen.findByRole('button', { name: /record a live testimonial/i }))
    await screen.findByTestId('stub-livekit-room')
    fireEvent.click(screen.getByRole('button', { name: /^leave$/i }))
    await screen.findByRole('button', { name: /rejoin/i })
    expect(calls.some((c) => c.url.endsWith('/end'))).toBe(false)
  })

  it('a host with a LIVE hosted session sees Rejoin, which re-mounts without a new schedule/start', async () => {
    const calls = mockApi({ hosted: [{ id: 'ts-7', title: null, status: 'LIVE' }] })
    render(<GoLiveTestimonial />)
    const rejoin = await screen.findByRole('button', { name: /rejoin/i })
    expect(screen.queryByRole('button', { name: /record a live testimonial/i })).toBeNull()
    fireEvent.click(rejoin)
    const room = await screen.findByTestId('stub-livekit-room')
    expect(room.getAttribute('data-video')).toBe('true')
    expect(calls.some((c) => c.url === '/api/testimonials/live/ts-7/token')).toBe(true)
    expect(calls.filter((c) => c.init?.method === 'POST')).toHaveLength(0)
  })

  it('End session from the entry POSTs /end and restores the go-live button', async () => {
    const calls = mockApi({ hosted: [{ id: 'ts-7', title: null, status: 'LIVE' }] })
    render(<GoLiveTestimonial />)
    await screen.findByRole('button', { name: /rejoin/i })
    fireEvent.click(screen.getByRole('button', { name: /end session/i }))
    await waitFor(() =>
      expect(calls.some((c) => c.url === '/api/testimonials/live/ts-7/end' && c.init?.method === 'POST')).toBe(true),
    )
    expect(await screen.findByRole('button', { name: /record a live testimonial/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /rejoin/i })).toBeNull()
  })
})

/** @jest-environment jsdom */
import { render, screen, waitFor, fireEvent } from '@testing-library/react'

jest.mock('@livekit/components-react', () => ({
  LiveKitRoom: ({ children }: any) => <div>{children}</div>,
  VideoConference: () => <div>stub-video-conference</div>,
}))
jest.mock('@livekit/components-styles', () => ({}), { virtual: true })
jest.mock('@/components/plans/FeatureLock', () => ({
  FeatureLock: ({ children }: any) => <>{children}</>,
}))

import { PrayerCirclesHub } from '@/components/prayer-circles/PrayerCirclesHub'

const DAY = 24 * 60 * 60 * 1000
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString()

type Session = {
  id: string
  scheduledAt: string
  status: string
  recordingMediaId?: string | null
  recordedAt?: string | null
}

function mockApi(detail: { isLeader?: boolean; sessions?: Session[] }) {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString()
    calls.push({ url, init })
    const res = (status: number, body: unknown) =>
      Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body }) as any
    if (url.endsWith('/sessions') && init?.method === 'POST') return res(201, { session: { id: 's-new' } })
    if (url === '/api/prayer-circles') {
      return res(200, {
        circles: [{ id: 'c1', name: 'Morning Circle', description: 'desc', leaderName: 'Grace', memberCount: 5, isMember: true }],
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

function localFuture() {
  const future = new Date(Date.now() + 2 * DAY)
  return new Date(future.getTime() - future.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

describe('Prayer recording UI', () => {
  describe('leader record opt-in', () => {
    it('shows a "Record this session" checkbox, default off, with the 7-day note', async () => {
      mockApi({ isLeader: true })
      await openCircle()
      const box = screen.getByLabelText(/record this session/i) as HTMLInputElement
      expect(box.type).toBe('checkbox')
      expect(box.checked).toBe(false)
      expect(screen.getByText(/watch the recording for 7 days/i)).toBeTruthy()
    })

    it('does not show the checkbox to a non-leader', async () => {
      mockApi({ isLeader: false })
      await openCircle()
      expect(screen.queryByLabelText(/record this session/i)).toBeNull()
    })

    it('posts recordRequested: true when checked', async () => {
      const calls = mockApi({ isLeader: true })
      await openCircle()
      fireEvent.change(screen.getByLabelText(/schedule a live session/i), { target: { value: localFuture() } })
      fireEvent.click(screen.getByLabelText(/record this session/i))
      fireEvent.click(screen.getByRole('button', { name: /^schedule$/i }))
      await waitFor(() => expect(calls.some((c) => c.url === '/api/prayer-circles/c1/sessions' && c.init?.method === 'POST')).toBe(true))
      const post = calls.find((c) => c.url === '/api/prayer-circles/c1/sessions' && c.init?.method === 'POST')!
      expect(JSON.parse(String(post.init!.body)).recordRequested).toBe(true)
    })

    it('posts recordRequested: false when left unchecked', async () => {
      const calls = mockApi({ isLeader: true })
      await openCircle()
      fireEvent.change(screen.getByLabelText(/schedule a live session/i), { target: { value: localFuture() } })
      fireEvent.click(screen.getByRole('button', { name: /^schedule$/i }))
      await waitFor(() => expect(calls.some((c) => c.url === '/api/prayer-circles/c1/sessions' && c.init?.method === 'POST')).toBe(true))
      const post = calls.find((c) => c.url === '/api/prayer-circles/c1/sessions' && c.init?.method === 'POST')!
      expect(JSON.parse(String(post.init!.body)).recordRequested).toBe(false)
    })
  })

  describe('recordings list', () => {
    it('renders a member-gated video for an in-window recording', async () => {
      mockApi({
        sessions: [{ id: 's1', scheduledAt: iso(-2 * DAY), status: 'ENDED', recordingMediaId: 'media-1', recordedAt: iso(-1 * DAY) }],
      })
      await openCircle()
      expect(screen.getByRole('heading', { name: /recordings/i })).toBeTruthy()
      const video = document.querySelector('video') as HTMLVideoElement
      expect(video).toBeTruthy()
      expect(video.getAttribute('src')).toBe('/api/media/objects/media-1')
      expect(video.hasAttribute('controls')).toBe(true)
      expect(video.getAttribute('preload')).toBe('metadata')
    })

    it('renders no video and no Recordings section for sessions without a recording', async () => {
      mockApi({
        sessions: [
          { id: 's1', scheduledAt: iso(-2 * DAY), status: 'ENDED', recordingMediaId: null, recordedAt: null },
          { id: 's2', scheduledAt: iso(-1 * DAY), status: 'ENDED' },
        ],
      })
      await openCircle()
      expect(document.querySelector('video')).toBeNull()
      expect(screen.queryByRole('heading', { name: /recordings/i })).toBeNull()
    })

    it('omits a recording older than 7 days', async () => {
      mockApi({
        sessions: [{ id: 's1', scheduledAt: iso(-10 * DAY), status: 'ENDED', recordingMediaId: 'media-old', recordedAt: iso(-8 * DAY) }],
      })
      await openCircle()
      expect(document.querySelector('video')).toBeNull()
      expect(screen.queryByRole('heading', { name: /recordings/i })).toBeNull()
    })

    it('lists only the in-window one when mixed', async () => {
      mockApi({
        sessions: [
          { id: 's1', scheduledAt: iso(-2 * DAY), status: 'ENDED', recordingMediaId: 'media-new', recordedAt: iso(-1 * DAY) },
          { id: 's2', scheduledAt: iso(-12 * DAY), status: 'ENDED', recordingMediaId: 'media-old', recordedAt: iso(-9 * DAY) },
        ],
      })
      await openCircle()
      const videos = document.querySelectorAll('video')
      expect(videos).toHaveLength(1)
      expect(videos[0].getAttribute('src')).toBe('/api/media/objects/media-new')
    })
  })
})

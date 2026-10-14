/** @jest-environment jsdom */
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { BookingRequestsPanel } from '@/components/coach/schedule/BookingRequestsPanel'
import { CoachStudentHub } from '@/components/coach/CoachStudentHub'

jest.mock('@/components/coach/MessageCoachPanel', () => ({ MessageCoachPanel: () => null }))

type Reply = { ok?: boolean; status?: number; json: unknown }

function mockFetch(routes: Record<string, Reply>) {
  const calls: { url: string; method: string; body: any }[] = []
  const fn = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    const key = Object.keys(routes).find((k) => {
      const [m, frag] = k.split(' ')
      return m === method && url.includes(frag)
    })
    const r = key ? routes[key] : { ok: false, status: 404, json: {} }
    return { ok: r.ok ?? true, status: r.status ?? 200, json: async () => r.json } as Response
  })
  ;(global as any).fetch = fn
  return calls
}

const req = (over: Record<string, unknown> = {}) => ({
  id: 'r1',
  serviceTitle: 'Intro Session',
  clientDisplayName: 'Pat Booker',
  startAt: '2026-12-07T14:00:00.000Z',
  endAt: '2026-12-07T15:00:00.000Z',
  note: 'Looking forward to it',
  ...over,
})

describe('BookingRequestsPanel', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('renders service, client, note and the three actions', () => {
    mockFetch({})
    render(<BookingRequestsPanel requests={[req()]} />)
    expect(screen.getByText('Intro Session')).toBeTruthy()
    expect(screen.getByText(/Pat Booker/)).toBeTruthy()
    expect(screen.getByText(/Looking forward to it/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Decline' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Send payment link' })).toBeTruthy()
  })

  it('shows nothing-pending copy when empty', () => {
    mockFetch({})
    render(<BookingRequestsPanel requests={[]} />)
    expect(screen.getByText(/No pending booking requests/)).toBeTruthy()
  })

  it('Confirm POSTs to /confirm then removes the row', async () => {
    const calls = mockFetch({ 'POST /api/coach/schedule/booking-requests/r1/confirm': { json: { ok: true } } })
    render(<BookingRequestsPanel requests={[req()]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(screen.queryByText('Intro Session')).toBeNull())
    expect(calls).toHaveLength(1)
    expect(calls[0].method).toBe('POST')
    expect(calls[0].url).toBe('/api/coach/schedule/booking-requests/r1/confirm')
  })

  it('Decline POSTs to /decline then removes the row', async () => {
    const calls = mockFetch({ 'POST /api/coach/schedule/booking-requests/r1/decline': { json: { ok: true } } })
    render(<BookingRequestsPanel requests={[req()]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }))
    await waitFor(() => expect(screen.queryByText('Intro Session')).toBeNull())
    expect(calls[0].url).toBe('/api/coach/schedule/booking-requests/r1/decline')
  })

  it('keeps the row and shows an inline alert when confirm fails', async () => {
    mockFetch({
      'POST /api/coach/schedule/booking-requests/r1/confirm': {
        ok: false,
        status: 409,
        json: { error: 'That slot is no longer free.' },
      },
    })
    render(<BookingRequestsPanel requests={[req()]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('That slot is no longer free.')
    expect(screen.getByText('Intro Session')).toBeTruthy()
  })

  it('Send payment link opens an inline input and POSTs { url }, keeping the row', async () => {
    const calls = mockFetch({
      'POST /api/coach/schedule/booking-requests/r1/payment-link': { json: { sent: true } },
    })
    render(<BookingRequestsPanel requests={[req()]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Send payment link' }))
    fireEvent.change(screen.getByLabelText('Payment link'), {
      target: { value: 'https://pay.example.com/inv/1' },
    })
    fireEvent.click(screen.getByRole('button', { name: /^send$/i }))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0].url).toBe('/api/coach/schedule/booking-requests/r1/payment-link')
    expect(calls[0].body).toEqual({ url: 'https://pay.example.com/inv/1' })
    expect(await screen.findByText(/Payment link sent/)).toBeTruthy()
    expect(screen.getByText('Intro Session')).toBeTruthy()
  })

  it('rejects a non-http(s) payment link client-side without POSTing', async () => {
    const calls = mockFetch({})
    render(<BookingRequestsPanel requests={[req()]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Send payment link' }))
    fireEvent.change(screen.getByLabelText('Payment link'), { target: { value: 'ftp://x' } })
    fireEvent.click(screen.getByRole('button', { name: /^send$/i }))
    expect(await screen.findByText(/valid http/i)).toBeTruthy()
    expect(calls).toHaveLength(0)
  })

  it('Cancel closes the payment-link input without POSTing', async () => {
    const calls = mockFetch({})
    render(<BookingRequestsPanel requests={[req()]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Send payment link' }))
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))
    expect(screen.queryByLabelText('Payment link')).toBeNull()
    expect(calls).toHaveLength(0)
  })
})

describe('CoachStudentHub pending confirmation', () => {
  const coach = { displayName: 'Coach Kay', avatar: null } as any
  const base = {
    coachUserId: 'c1',
    counselorId: null,
    sessionCount: 0,
    courses: [],
    forum: null,
    upcomingAppointments: [],
  }

  it('lists pending bookings under Pending confirmation', () => {
    const hub = {
      ...base,
      pendingBookings: [
        {
          id: 'b1',
          title: 'Intro Session',
          startAt: new Date('2026-12-07T14:00:00.000Z'),
          endAt: new Date('2026-12-07T15:00:00.000Z'),
        },
      ],
    } as any
    render(<CoachStudentHub coach={coach} hub={hub} currentUserId="u1" />)
    expect(screen.getByText('Pending confirmation')).toBeTruthy()
    expect(screen.getByText('Intro Session')).toBeTruthy()
    expect(screen.getByText(/Dec 7, 2:00 PM - 3:00 PM UTC/)).toBeTruthy()
  })

  it('omits the section when there are none', () => {
    render(<CoachStudentHub coach={coach} hub={{ ...base, pendingBookings: [] } as any} currentUserId="u1" />)
    expect(screen.queryByText('Pending confirmation')).toBeNull()
  })
})

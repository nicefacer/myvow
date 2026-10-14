import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { ScheduleCalendar } from '@/components/coach/schedule/ScheduleCalendar'
import { DayAgenda } from '@/components/coach/schedule/DayAgenda'
import { AvailabilityEditor } from '@/components/coach/schedule/AvailabilityEditor'
import { AppointmentDialog } from '@/components/coach/schedule/AppointmentDialog'
import type { Appt } from '@/components/coach/schedule/types'
import { CoachStudentHub } from '@/components/coach/CoachStudentHub'

type Reply = { ok?: boolean; status?: number; json: unknown }
type Handler = Reply | ((url: string, init?: RequestInit) => Reply)

/** URL-substring + method routed fetch mock. */
function mockFetch(routes: Record<string, Handler>) {
  const calls: { url: string; method: string; body: any }[] = []
  const fn = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    const key = Object.keys(routes).find((k) => {
      const [m, frag] = k.includes(' ') ? k.split(' ') : ['GET', k]
      return m === method && url.includes(frag)
    })
    const h = key ? routes[key] : { ok: false, status: 404, json: {} }
    const r = typeof h === 'function' ? h(url, init) : h
    return {
      ok: r.ok ?? true,
      status: r.status ?? 200,
      json: async () => r.json,
    } as Response
  })
  ;(global as any).fetch = fn
  return calls
}

const appt = (over: Partial<Appt> = {}): Appt => ({
  id: 'a1',
  clientUserId: 'u1',
  clientLabel: null,
  client: { id: 'u1', displayName: 'Jane Doe' },
  title: 'Intro session',
  startAt: '2026-10-07T14:00:00.000Z',
  endAt: '2026-10-07T15:00:00.000Z',
  notes: null,
  meetingLink: 'https://meet.example.com/abc',
  location: null,
  status: 'SCHEDULED',
  ...over,
})

describe('coach schedule UI (Slice 20a Task 3)', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('calendar renders a week of appointments from the range fetch, shaded by availability', async () => {
    const calls = mockFetch({
      '/availability': {
        json: { availability: [{ dayOfWeek: 3, startMinutes: 540, endMinutes: 1020, timezone: 'UTC' }] },
      },
      '/appointments': {
        json: {
          appointments: [
            appt(),
            appt({
              id: 'a2',
              client: null,
              clientUserId: null,
              clientLabel: 'Walk-in prep',
              title: 'Prep',
              startAt: '2026-10-09T10:00:00.000Z',
              endAt: '2026-10-09T10:30:00.000Z',
            }),
          ],
        },
      },
      '/time-off': { json: { timeOff: [] } },
    })
    render(<ScheduleCalendar initialDate="2026-10-07" />)

    expect(await screen.findByText(/2:00 PM Jane Doe/)).toBeInTheDocument()
    expect(screen.getByText(/10:00 AM Walk-in prep/)).toBeInTheDocument()
    expect(screen.getByText(/Available 09:00-17:00/)).toBeInTheDocument()

    const range = calls.find((c) => c.url.includes('/appointments'))!
    expect(range.url).toContain('from=2026-10-04T00%3A00%3A00.000Z')
    expect(range.url).toContain('to=2026-10-11T00%3A00%3A00.000Z')
  })

  it('opens the edit callback when an appointment is clicked', async () => {
    mockFetch({
      '/availability': { json: { availability: [] } },
      '/appointments': { json: { appointments: [appt()] } },
      '/time-off': { json: { timeOff: [] } },
    })
    const onOpen = jest.fn()
    render(<ScheduleCalendar initialDate="2026-10-07" onOpenAppointment={onOpen} />)
    fireEvent.click(await screen.findByText(/Jane Doe/))
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' }))
  })

  it('day agenda lists client name, time and a safe meeting link for the selected day', () => {
    render(
      <DayAgenda
        day="2026-10-07"
        todayKey="2026-10-07"
        timezone="UTC"
        appointments={[
          appt(),
          appt({ id: 'a3', clientUserId: null, client: null, clientLabel: 'Coach block', meetingLink: 'javascript:alert(1)', startAt: '2026-10-07T16:00:00.000Z', endAt: '2026-10-07T17:00:00.000Z' }),
          appt({ id: 'a4', startAt: '2026-10-08T14:00:00.000Z', endAt: '2026-10-08T15:00:00.000Z', client: { id: 'x', displayName: 'Other Day' } }),
        ]}
      />
    )
    expect(screen.getByText(/Today: 2 sessions/)).toBeInTheDocument()
    expect(screen.getByText('Jane Doe')).toBeInTheDocument()
    expect(screen.getByText(/2:00 PM - 3:00 PM/)).toBeInTheDocument()
    expect(screen.getByText('Coach block')).toBeInTheDocument()
    expect(screen.queryByText('Other Day')).not.toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'https://meet.example.com/abc' })
    expect(link).toHaveAttribute('href', 'https://meet.example.com/abc')
    // an unsafe scheme is shown as text, never as an anchor
    expect(screen.getByText('javascript:alert(1)').closest('a')).toBeNull()
  })

  it('availability editor PUTs the weekly windows with the timezone', async () => {
    const calls = mockFetch({
      'PUT /availability': { json: { availability: [] } },
      '/availability': {
        json: { availability: [{ dayOfWeek: 1, startMinutes: 540, endMinutes: 720, timezone: 'America/Chicago' }] },
      },
      '/time-off': { json: { timeOff: [] } },
    })
    render(<AvailabilityEditor />)
    await screen.findByDisplayValue('09:00')
    fireEvent.click(screen.getByRole('button', { name: /add window/i }))
    fireEvent.change(screen.getByLabelText('Day 2'), { target: { value: '4' } })
    fireEvent.change(screen.getByLabelText('Start 2'), { target: { value: '13:30' } })
    fireEvent.change(screen.getByLabelText('End 2'), { target: { value: '16:00' } })
    fireEvent.click(screen.getByRole('button', { name: /save availability/i }))

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({
      windows: [
        { dayOfWeek: 1, startMinutes: 540, endMinutes: 720, timezone: 'America/Chicago' },
        { dayOfWeek: 4, startMinutes: 810, endMinutes: 960, timezone: 'America/Chicago' },
      ],
    })
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
  })

  it('availability editor adds and removes time off', async () => {
    const calls = mockFetch({
      '/availability': { json: { availability: [] } },
      'POST /time-off': {
        status: 201,
        json: { timeOff: { id: 't1', startAt: '2026-11-01T00:00:00.000Z', endAt: '2026-11-03T00:00:00.000Z', reason: 'Trip' } },
      },
      'DELETE /time-off/t1': { json: { ok: true } },
      '/time-off': { json: { timeOff: [] } },
    })
    render(<AvailabilityEditor />)
    await screen.findByText(/No time off scheduled/)
    fireEvent.change(screen.getByLabelText('Time off start'), { target: { value: '2026-11-01T00:00' } })
    fireEvent.change(screen.getByLabelText('Time off end'), { target: { value: '2026-11-03T00:00' } })
    fireEvent.change(screen.getByLabelText('Time off reason'), { target: { value: 'Trip' } })
    fireEvent.click(screen.getByRole('button', { name: /add time off/i }))
    await screen.findByRole('button', { name: /remove time off t1/i })
    const post = calls.find((c) => c.method === 'POST')!
    expect(post.body.reason).toBe('Trip')
    expect(post.body.endAt > post.body.startAt).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: /remove time off t1/i }))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/time-off/t1'))).toBe(true))
  })

  describe('appointment dialog', () => {
    const clientsRoute = {
      '/clients': { json: { clients: [{ userId: 'u1', displayName: 'Jane Doe' }, { userId: 'u2', displayName: 'Sam' }] } },
    }
    const open = (props: Partial<React.ComponentProps<typeof AppointmentDialog>> = {}) => {
      const onSaved = jest.fn()
      const onClose = jest.fn()
      render(
        <AppointmentDialog open timezone="UTC" defaultDay="2026-10-12" onSaved={onSaved} onClose={onClose} {...props} />
      )
      return { onSaved, onClose }
    }

    it('requires a title and a start', async () => {
      const calls = mockFetch(clientsRoute)
      open()
      await screen.findByRole('option', { name: 'Jane Doe' })
      fireEvent.click(screen.getByRole('button', { name: /create appointment/i }))
      expect(await screen.findByRole('alert')).toHaveTextContent(/title is required/i)

      fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Check-in' } })
      fireEvent.change(screen.getByLabelText('Start'), { target: { value: '' } })
      fireEvent.click(screen.getByRole('button', { name: /create appointment/i }))
      expect(await screen.findByRole('alert')).toHaveTextContent(/start time is required/i)
      expect(calls.some((c) => c.method === 'POST')).toBe(false)
    })

    it('POSTs an engaged client appointment', async () => {
      const calls = mockFetch({ ...clientsRoute, 'POST /appointments': { status: 201, json: { appointment: appt() } } })
      const { onSaved, onClose } = open()
      await screen.findByRole('option', { name: 'Jane Doe' })
      fireEvent.change(screen.getByLabelText('Client'), { target: { value: 'u1' } })
      // a picked client hides the coach-only label
      expect(screen.queryByLabelText(/Label/)).not.toBeInTheDocument()
      fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Check-in' } })
      fireEvent.change(screen.getByLabelText('Start'), { target: { value: '2026-10-12T10:00' } })
      fireEvent.change(screen.getByLabelText(/Duration/), { target: { value: '45' } })
      fireEvent.change(screen.getByLabelText('Meeting link'), { target: { value: 'https://meet.example.com/x' } })
      fireEvent.click(screen.getByRole('button', { name: /create appointment/i }))

      await waitFor(() => expect(onSaved).toHaveBeenCalled())
      expect(onClose).toHaveBeenCalled()
      expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
        clientUserId: 'u1',
        clientLabel: null,
        title: 'Check-in',
        startAt: '2026-10-12T10:00:00.000Z',
        endAt: '2026-10-12T10:45:00.000Z',
        notes: null,
        meetingLink: 'https://meet.example.com/x',
        location: null,
      })
    })

    it('POSTs a coach-only appointment with a free-text label', async () => {
      const calls = mockFetch({ ...clientsRoute, 'POST /appointments': { status: 201, json: { appointment: appt() } } })
      const { onSaved } = open()
      await screen.findByRole('option', { name: 'Sam' })
      fireEvent.change(screen.getByLabelText(/Label/), { target: { value: 'Prospect call' } })
      fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Intro' } })
      fireEvent.click(screen.getByRole('button', { name: /create appointment/i }))
      await waitFor(() => expect(onSaved).toHaveBeenCalled())
      const body = calls.find((c) => c.method === 'POST')!.body
      expect(body.clientUserId).toBeNull()
      expect(body.clientLabel).toBe('Prospect call')
      expect(body.startAt).toBe('2026-10-12T09:00:00.000Z')
      expect(body.endAt).toBe('2026-10-12T10:00:00.000Z')
    })

    it('shows an overlap 409 inline and stays open', async () => {
      mockFetch({
        ...clientsRoute,
        'POST /appointments': { ok: false, status: 409, json: { error: 'That time overlaps another appointment.' } },
      })
      const { onSaved, onClose } = open()
      await screen.findByRole('option', { name: 'Sam' })
      fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Clash' } })
      fireEvent.click(screen.getByRole('button', { name: /create appointment/i }))
      expect(await screen.findByRole('alert')).toHaveTextContent('That time overlaps another appointment.')
      expect(onSaved).not.toHaveBeenCalled()
      expect(onClose).not.toHaveBeenCalled()
    })

    it('shows a bad-link 400 inline', async () => {
      mockFetch({
        ...clientsRoute,
        'POST /appointments': { ok: false, status: 400, json: { error: 'Must be an http(s) URL.' } },
      })
      open()
      await screen.findByRole('option', { name: 'Sam' })
      fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Bad link' } })
      fireEvent.change(screen.getByLabelText('Meeting link'), { target: { value: 'javascript:alert(1)' } })
      fireEvent.click(screen.getByRole('button', { name: /create appointment/i }))
      expect(await screen.findByRole('alert')).toHaveTextContent('Must be an http(s) URL.')
    })

    it('cancelling an appointment PATCHes status CANCELLED', async () => {
      const calls = mockFetch({
        ...clientsRoute,
        'PATCH /appointments/a1': { json: { appointment: appt({ status: 'CANCELLED' }) } },
      })
      const { onSaved } = open({ appointment: appt() })
      expect(await screen.findByRole('dialog', { name: /edit appointment/i })).toBeInTheDocument()
      expect(screen.getByDisplayValue('Intro session')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: /cancel appointment/i }))
      await waitFor(() => expect(onSaved).toHaveBeenCalled())
      const patch = calls.find((c) => c.method === 'PATCH')!
      expect(patch.url).toContain('/appointments/a1')
      expect(patch.body).toEqual({ status: 'CANCELLED' })
    })

    it('edit saves a PATCH with the changed fields', async () => {
      const calls = mockFetch({ ...clientsRoute, 'PATCH /appointments/a1': { json: { appointment: appt() } } })
      const { onSaved } = open({ appointment: appt() })
      await screen.findByDisplayValue('Intro session')
      fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Renamed' } })
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }))
      await waitFor(() => expect(onSaved).toHaveBeenCalled())
      const body = calls.find((c) => c.method === 'PATCH')!.body
      expect(body.title).toBe('Renamed')
      expect(body.startAt).toBe('2026-10-07T14:00:00.000Z')
      expect(body.endAt).toBe('2026-10-07T15:00:00.000Z')
      expect(body.status).toBeUndefined()
    })
  })
})

describe('CoachStudentHub upcoming appointments', () => {
  jest.mock('@/components/coach/MessageCoachPanel', () => ({ MessageCoachPanel: () => null }))
  const coach = { displayName: 'Coach Kay', avatar: null } as any
  const hubWith = (meetingLink: string | null) =>
    ({
      coachUserId: 'c1',
      counselorId: null,
      sessionCount: 0,
      courses: [],
      forum: null,
      upcomingAppointments: [
        {
          id: 'a1',
          title: 'Kickoff call',
          startAt: new Date('2026-10-07T14:00:00.000Z'),
          endAt: new Date('2026-10-07T15:00:00.000Z'),
          meetingLink,
          location: null,
        },
      ],
    }) as any

  it('renders title, time and a link anchor for an https meeting link', () => {
    render(<CoachStudentHub coach={coach} hub={hubWith('https://meet.example.com/x')} currentUserId="u1" />)
    expect(screen.getByText('Kickoff call')).toBeTruthy()
    expect(screen.getByText(/Oct 7, 2:00 PM - 3:00 PM UTC/)).toBeTruthy()
    const a = screen.getByRole('link', { name: 'https://meet.example.com/x' })
    expect(a.getAttribute('href')).toBe('https://meet.example.com/x')
  })

  it('renders a javascript: meeting link as text, not an anchor', () => {
    render(<CoachStudentHub coach={coach} hub={hubWith('javascript:alert(1)')} currentUserId="u1" />)
    expect(screen.getByText('javascript:alert(1)')).toBeTruthy()
    expect(document.querySelector('a[href^="javascript"]')).toBeNull()
  })

  it('shows a quiet empty state with no appointments', () => {
    const hub = { ...hubWith(null), upcomingAppointments: [] }
    render(<CoachStudentHub coach={coach} hub={hub} currentUserId="u1" />)
    expect(screen.getByText('No upcoming appointments.')).toBeTruthy()
  })
})

/** @jest-environment jsdom */
import { render, screen, waitFor, fireEvent } from '@testing-library/react'

const push = jest.fn()
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}))

import { BookSessionDialog } from '@/components/coach/BookSessionDialog'
import { safeNextPath } from '@/lib/safe-next'

type Reply = { ok?: boolean; status?: number; json: unknown }

/** URL-substring + method routed fetch mock. */
function mockFetch(routes: Record<string, Reply>) {
  const calls: { url: string; method: string; body: any }[] = []
  ;(global as any).fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    const key = Object.keys(routes).find((k) => {
      const [m, frag] = k.includes(' ') ? k.split(' ') : ['GET', k]
      return m === method && url.includes(frag)
    })
    const r = key ? routes[key] : { ok: false, status: 404, json: {} }
    return { ok: r.ok ?? true, status: r.status ?? 200, json: async () => r.json } as Response
  })
  return calls
}

const services = [
  { id: 'svc1', title: 'Intro session', price: '$80', type: 'video' as const, duration: '60 min' },
  { id: 'svc2', title: 'Deep dive', price: '$150', type: 'in-person' as const, duration: '90 min' },
]
const SLOT = { startAt: '2099-01-05T15:00:00.000Z', endAt: '2099-01-05T16:00:00.000Z' }

const renderDialog = () =>
  render(
    <BookSessionDialog
      handle="jane-doe"
      services={services}
      basePath="/client/dashboard/meet-your-coach"
    />
  )

async function openAndPickSlot() {
  fireEvent.click(screen.getByRole('button', { name: /request a session/i }))
  fireEvent.click(screen.getByRole('button', { name: /intro session/i }))
  const slotBtn = await screen.findByTestId('slot-option')
  fireEvent.click(slotBtn)
}

describe('BookSessionDialog (Slice 20b Task 5)', () => {
  beforeEach(() => jest.clearAllMocks())

  it('lists the services once opened', () => {
    mockFetch({})
    renderDialog()
    fireEvent.click(screen.getByRole('button', { name: /request a session/i }))
    expect(screen.getByRole('button', { name: /intro session/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /deep dive/i })).toBeInTheDocument()
  })

  it('choosing a service fetches and renders open slots', async () => {
    const calls = mockFetch({ '/api/coach/jane-doe/slots': { json: { slots: [SLOT] } } })
    renderDialog()
    fireEvent.click(screen.getByRole('button', { name: /request a session/i }))
    fireEvent.click(screen.getByRole('button', { name: /intro session/i }))
    expect(await screen.findByTestId('slot-option')).toBeInTheDocument()
    const slotCall = calls.find((c) => c.url.includes('/slots'))!
    expect(slotCall.url).toContain('/api/coach/jane-doe/slots?')
    expect(slotCall.url).toContain('serviceId=svc1')
    expect(slotCall.url).toContain('from=')
    expect(slotCall.url).toContain('to=')
  })

  it('shows a message when there are no open slots', async () => {
    mockFetch({ '/api/coach/jane-doe/slots': { json: { slots: [] } } })
    renderDialog()
    fireEvent.click(screen.getByRole('button', { name: /request a session/i }))
    fireEvent.click(screen.getByRole('button', { name: /intro session/i }))
    expect(await screen.findByText(/no open times/i)).toBeInTheDocument()
  })

  it('submits serviceId + startAt + note and shows the confirmation', async () => {
    const calls = mockFetch({
      '/api/coach/jane-doe/slots': { json: { slots: [SLOT] } },
      'POST /api/coach/jane-doe/book': { status: 201, json: { id: 'b1' } },
    })
    renderDialog()
    await openAndPickSlot()
    fireEvent.change(screen.getByLabelText(/note/i), { target: { value: 'Looking forward' } })
    fireEvent.click(screen.getByRole('button', { name: /send request/i }))

    expect(await screen.findByText(/request sent/i)).toBeInTheDocument()
    const post = calls.find((c) => c.method === 'POST')!
    expect(post.url).toBe('/api/coach/jane-doe/book')
    expect(post.body.serviceId).toBe('svc1')
    expect(post.body.startAt).toBe(SLOT.startAt)
    expect(post.body.note).toBe('Looking forward')
    expect(push).not.toHaveBeenCalled()
  })

  it('a 401 sends the visitor to register with a safe next path', async () => {
    mockFetch({
      '/api/coach/jane-doe/slots': { json: { slots: [SLOT] } },
      'POST /api/coach/jane-doe/book': { ok: false, status: 401, json: { error: 'Sign in' } },
    })
    renderDialog()
    await openAndPickSlot()
    fireEvent.click(screen.getByRole('button', { name: /send request/i }))
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1))
    expect(push).toHaveBeenCalledWith(
      '/register?next=' + encodeURIComponent('/client/dashboard/meet-your-coach/jane-doe')
    )
  })

  it('on a 409 shows the error and reloads the open slots', async () => {
    const calls = mockFetch({
      '/api/coach/jane-doe/slots': { json: { slots: [SLOT] } },
      'POST /api/coach/jane-doe/book': {
        ok: false,
        status: 409,
        json: { error: 'That time was just taken.' },
      },
    })
    renderDialog()
    await openAndPickSlot()
    const slotsBefore = calls.filter((c) => c.url.includes('/slots')).length
    fireEvent.click(screen.getByRole('button', { name: /send request/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/just taken/i)
    expect(push).not.toHaveBeenCalled()
    // the stale slot is cleared and the open times are re-fetched
    await waitFor(() =>
      expect(calls.filter((c) => c.url.includes('/slots')).length).toBeGreaterThan(slotsBefore)
    )
  })
})

describe('safeNextPath', () => {
  it('accepts a single-slash path', () => {
    expect(safeNextPath('/client/dashboard/meet-your-coach/x')).toBe(
      '/client/dashboard/meet-your-coach/x'
    )
  })

  it.each([
    ['https://evil.test'],
    ['//evil.test'],
    ['http://x'],
    [String.fromCharCode(92) + 'evil'],
    ['/' + String.fromCharCode(92) + 'evil.test'],
    ['javascript:alert(1)'],
    [''],
    [null],
  ])('rejects %p', (raw) => {
    expect(safeNextPath(raw as string | null)).toBeNull()
  })
})

import { StrictMode } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CodeGate } from '@/components/auth/CodeGate'

const replace = jest.fn()
const update = jest.fn()
const signOut = jest.fn()
let mockSearch = ''
let mockRole: string | undefined

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(mockSearch),
}))
jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: mockRole ? { user: { role: mockRole } } : null, update }),
  signOut: (...a: unknown[]) => signOut(...a),
}))
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }))

type Reply = { status?: number; body: unknown }
type Handler = Reply | (() => Reply | Promise<Reply>)

function mockFetch(handlers: Record<string, Handler>) {
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    const key = Object.keys(handlers).find((k) => url.includes(k))
    const raw = key ? handlers[key] : { status: 404, body: {} }
    const h = typeof raw === 'function' ? await raw() : raw
    return {
      ok: (h.status ?? 200) < 400,
      status: h.status ?? 200,
      json: async () => h.body,
    } as Response
  }) as unknown as typeof fetch
}

const calls = () => (global.fetch as jest.Mock).mock.calls as [string, RequestInit | undefined][]
const callsTo = (path: string) => calls().filter((c) => String(c[0]).includes(path))

const sentCode = (ms = 300000): Reply => ({
  body: { sent: true, expiresAt: new Date(Date.now() + ms).toISOString(), channels: ['email'] },
})

/** An untrusted browser that has been sent a code; `verify` is what the server answers. */
function untrusted(verify?: Handler, requestReply: Reply = sentCode()) {
  mockFetch({
    '/api/auth/device/check': { body: { trusted: false } },
    '/api/auth/code/request': requestReply,
    ...(verify ? { '/api/auth/code/verify': verify } : {}),
  })
}

const field = async () => (await screen.findByLabelText(/verification code/i)) as HTMLInputElement
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } })
const confirm = () => fireEvent.click(screen.getByRole('button', { name: /confirm/i }))

const wrong = (reason: string, error: string): Reply => ({
  status: 400,
  body: { verified: false, reason, error },
})

beforeEach(() => {
  jest.clearAllMocks()
  jest.useRealTimers()
  mockSearch = ''
  mockRole = undefined
})

describe('CodeGate: getting in', () => {
  it('skips straight through when the browser is already trusted', async () => {
    mockFetch({ '/api/auth/device/check': { body: { trusted: true } } })
    render(<CodeGate />)

    await waitFor(() => expect(update).toHaveBeenCalled())
    expect(replace).toHaveBeenCalledWith(expect.stringContaining('/auth/welcome'))
    // No code was ever requested.
    expect(callsTo('/api/auth/code/request')).toHaveLength(0)
  })

  it('sends a member with no session back to the login page', async () => {
    mockFetch({ '/api/auth/device/check': { status: 401, body: { error: 'Unauthorized' } } })
    render(<CodeGate />)

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/auth/c/login'))
    expect(callsTo('/api/auth/code/request')).toHaveLength(0)
  })

  it('requests a code and shows the entry field when the browser is not trusted', async () => {
    untrusted()
    render(<CodeGate />)

    expect(await field()).toBeInTheDocument()
    expect(callsTo('/api/auth/code/request')).toHaveLength(1)
  })

  it('checks the device exactly once, even when React mounts the effect twice', async () => {
    untrusted()
    render(
      <StrictMode>
        <CodeGate />
      </StrictMode>
    )

    await field()
    expect(callsTo('/api/auth/device/check')).toHaveLength(1)
    expect(callsTo('/api/auth/code/request')).toHaveLength(1)
  })

  it('accepts only digits in the field, so a pasted code arrives clean', async () => {
    untrusted()
    render(<CodeGate />)

    const input = await field()
    type(input, '12a3b4c5d6')
    expect(input.value).toBe('123456')
    type(input, '123 456')
    expect(input.value).toBe('123456')
    type(input, '123-456-789')
    expect(input.value).toBe('123456')
  })

  it('offers the spam folder, because that is where the next question comes from', async () => {
    untrusted()
    render(<CodeGate />)
    expect(await screen.findByText(/spam/i)).toBeInTheDocument()
  })

  it('says the code could not be sent rather than waiting on one that is not coming', async () => {
    untrusted(undefined, { status: 503, body: { error: 'We could not send your code just now.' } })
    render(<CodeGate />)

    expect(await screen.findByText(/could not send your code/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/verification code/i)).not.toBeInTheDocument()
  })

  it('lets the member retry after a send failure, asking for a code again', async () => {
    untrusted(undefined, { status: 503, body: { error: 'We could not send your code just now.' } })
    render(<CodeGate />)

    fireEvent.click(await screen.findByRole('button', { name: /try again/i }))
    await waitFor(() => expect(callsTo('/api/auth/code/request')).toHaveLength(2))
    // The device is still only checked once.
    expect(callsTo('/api/auth/device/check')).toHaveLength(1)
  })
})

describe('CodeGate: a correct code', () => {
  it('sends the code in the body, refreshes the session, and continues', async () => {
    mockSearch = 'remember=1'
    untrusted({ body: { verified: true } })
    render(<CodeGate />)

    type(await field(), '123456')
    confirm()

    await waitFor(() => expect(update).toHaveBeenCalled())
    expect(replace).toHaveBeenCalledWith(expect.stringContaining('/auth/welcome'))

    const [url, init] = callsTo('/api/auth/code/verify')[0]
    expect(JSON.parse(String(init?.body))).toEqual({ purpose: 'LOGIN', code: '123456', remember: true })
    // The code travels in the POST body and nowhere else.
    for (const [u] of calls()) expect(String(u)).not.toContain('123456')
    for (const [target] of replace.mock.calls) expect(String(target)).not.toContain('123456')
    expect(String(url)).not.toContain('?')
  })

  it('carries the opaque next token to the welcome page, and no more', async () => {
    mockSearch = 'next=L2NvYWNo&remember=1'
    untrusted({ body: { verified: true } })
    render(<CodeGate />)

    type(await field(), '123456')
    confirm()

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/auth/welcome?next=L2NvYWNo'))
  })

  it('reaches the welcome page with no query when there is nothing to carry', async () => {
    untrusted({ body: { verified: true } })
    render(<CodeGate />)

    type(await field(), '123456')
    confirm()

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/auth/welcome'))
  })

  it('does not remember the browser when nothing says to (a bounce from middleware carries no choice)', async () => {
    untrusted({ body: { verified: true } })
    render(<CodeGate />)

    type(await field(), '123456')
    confirm()

    await waitFor(() => expect(update).toHaveBeenCalled())
    const body = JSON.parse(String(callsTo('/api/auth/code/verify')[0][1]?.body))
    expect(body.remember).toBe(false)
  })

  it('passes the login form choice not to remember this browser', async () => {
    mockSearch = 'remember=0'
    untrusted({ body: { verified: true } })
    render(<CodeGate />)

    type(await field(), '123456')
    confirm()

    await waitFor(() => expect(update).toHaveBeenCalled())
    const body = JSON.parse(String(callsTo('/api/auth/code/verify')[0][1]?.body))
    expect(body.remember).toBe(false)
  })

  it('does not decide for itself: an OK response without verified:true gets no further', async () => {
    untrusted({ status: 200, body: {} })
    render(<CodeGate />)

    type(await field(), '123456')
    confirm()

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    expect(callsTo('/api/auth/code/verify')).toHaveLength(1)
    expect(update).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
  })
})

describe('CodeGate: a code that did not work, by reason', () => {
  it('mismatch: stays on the page, says why, clears the field, and lets them try again', async () => {
    untrusted(wrong('mismatch', 'That code did not match. Please check the digits and try again.'))
    render(<CodeGate />)

    const input = await field()
    type(input, '000000')
    confirm()

    expect(await screen.findByText(/did not match/i)).toBeInTheDocument()
    expect(input.value).toBe('')
    expect(signOut).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    // They can go again.
    expect(input).toBeEnabled()
    type(input, '111111')
    expect(screen.getByRole('button', { name: /confirm/i })).toBeEnabled()
  })

  it.each([
    ['no_code', /no code waiting\. request a new one below/i],
    ['superseded', /replaced by a newer one.*request a new one below/i],
  ])('%s: points at the button that is actually there, and offers it at once', async (reason, pattern) => {
    // The route's own sentence says "sign in again", which this page does not
    // do for these two, so the gate says something it can honour.
    untrusted(wrong(reason, 'Sign in again to get a new one.'))
    render(<CodeGate />)

    type(await field(), '222222')
    confirm()

    expect(await screen.findByText(pattern)).toBeInTheDocument()
    expect(screen.queryByText(/sign in again/i)).not.toBeInTheDocument()
    expect(signOut).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()

    // No 60 second wait: there is nothing in flight to wait for.
    const resend = screen.getByRole('button', { name: /send a new code/i })
    expect(resend).toBeEnabled()
    fireEvent.click(resend)
    await waitFor(() => expect(callsTo('/api/auth/code/request')).toHaveLength(2))
  })

  it('a mismatch does not unlock resend early', async () => {
    untrusted(wrong('mismatch', 'That code did not match. Please check the digits and try again.'))
    render(<CodeGate />)

    type(await field(), '000000')
    confirm()

    await screen.findByText(/did not match/i)
    expect(screen.getByRole('button', { name: /send a new code/i })).toBeDisabled()
  })

  it('expired: signs out and returns to the login page with the expiry reason', async () => {
    untrusted(wrong('expired', 'That code has expired. Sign in again and we will send you a new one.'))
    render(<CodeGate />)

    type(await field(), '333333')
    confirm()

    await waitFor(() =>
      expect(signOut).toHaveBeenCalledWith({ callbackUrl: '/auth/c/login?reason=code-expired' })
    )
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(update).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
  })

  it('locked_out: signs out and returns to the login page with a distinct reason', async () => {
    untrusted(wrong('locked_out', 'Too many attempts on that code. Sign in again to get a new one.'))
    render(<CodeGate />)

    type(await field(), '444444')
    confirm()

    await waitFor(() =>
      expect(signOut).toHaveBeenCalledWith({ callbackUrl: '/auth/c/login?reason=code-locked' })
    )
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(update).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
  })

  it('a network failure while verifying leaves them on the page to try again', async () => {
    untrusted(() => {
      throw new Error('offline')
    })
    render(<CodeGate />)

    const input = await field()
    type(input, '555555')
    confirm()

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/i)
    expect(signOut).not.toHaveBeenCalled()
    await waitFor(() => expect(input).toBeEnabled())
  })
})

describe('CodeGate: returning to the right portal', () => {
  // Mirrors the PORTALS table in middleware. A coach whose code expires must
  // land on the coach login, not on a page branded "Member Portal".
  it.each([
    ['MEMBER', '/auth/c/login'],
    ['COACH', '/auth/o/login'],
    ['ADMIN', '/auth/d/login'],
    ['SUPER_ADMIN', '/auth/d/login'],
    ['STAFF', '/auth/s/login'],
    ['VOLUNTEER', '/auth/a/login'],
    ['SOMETHING_NEW', '/auth/c/login'],
    [undefined, '/auth/c/login'],
  ])('%s: an expired code returns to %s', async (role, login) => {
    mockRole = role
    untrusted(wrong('expired', 'That code has expired.'))
    render(<CodeGate />)

    type(await field(), '333333')
    confirm()

    await waitFor(() =>
      expect(signOut).toHaveBeenCalledWith({ callbackUrl: `${login}?reason=code-expired` })
    )
  })

  it('a locked-out code returns a coach to the coach login with the locked reason', async () => {
    mockRole = 'COACH'
    untrusted(wrong('locked_out', 'Too many attempts.'))
    render(<CodeGate />)

    type(await field(), '444444')
    confirm()

    await waitFor(() =>
      expect(signOut).toHaveBeenCalledWith({ callbackUrl: '/auth/o/login?reason=code-locked' })
    )
  })

  it('the countdown reaching zero returns a staff member to the staff login', async () => {
    mockRole = 'STAFF'
    untrusted(undefined, sentCode(1200))
    render(<CodeGate />)

    await field()
    await waitFor(
      () => expect(signOut).toHaveBeenCalledWith({ callbackUrl: '/auth/s/login?reason=code-expired' }),
      { timeout: 4000 }
    )
  })

  it('"Not you? Sign out" goes to the signed-in role\'s own portal', async () => {
    mockRole = 'ADMIN'
    untrusted()
    render(<CodeGate />)

    await field()
    fireEvent.click(screen.getByRole('button', { name: /not you/i }))
    expect(signOut).toHaveBeenCalledWith({ callbackUrl: '/auth/d/login' })
  })

  it('no session at all (a 401) goes to the member login, which has no role to read', async () => {
    mockRole = 'COACH'
    mockFetch({ '/api/auth/device/check': { status: 401, body: {} } })
    render(<CodeGate />)

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/auth/c/login'))
  })
})

describe('CodeGate: when signing out fails', () => {
  it('does not strand the member on a disabled form: says so and offers to try again', async () => {
    signOut.mockRejectedValueOnce(new Error('network'))
    untrusted(wrong('expired', 'That code has expired.'))
    render(<CodeGate />)

    type(await field(), '333333')
    confirm()

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not sign you out/i)
    expect(signOut).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(2))
    // The retry asks for the same thing the first attempt did.
    expect(signOut).toHaveBeenLastCalledWith({ callbackUrl: '/auth/c/login?reason=code-expired' })
  })
})

describe('CodeGate: submitting twice', () => {
  it('sends one verification, so the loser of a race never shows an error on the way in', async () => {
    // The first request wins. If a second were allowed to go, the store would
    // answer it no_code, and that failure would paint over a successful login.
    let verifies = 0
    untrusted(async () => {
      verifies += 1
      await new Promise((r) => setTimeout(r, 20))
      return verifies === 1
        ? { body: { verified: true } }
        : wrong('no_code', 'There is no code waiting to be entered.')
    })
    render(<CodeGate />)

    const input = await field()
    type(input, '123456')
    const form = input.closest('form') as HTMLFormElement
    // Two submissions before the first answer arrives: Enter twice, or a
    // double click that beat the re-render.
    fireEvent.submit(form)
    fireEvent.submit(form)

    await waitFor(() => expect(replace).toHaveBeenCalledWith(expect.stringContaining('/auth/welcome')))
    expect(callsTo('/api/auth/code/verify')).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(/no code waiting/i)).not.toBeInTheDocument()
  })
})

describe('CodeGate: the countdown and resend', () => {
  it('ends the session with the expiry reason when the countdown reaches zero', async () => {
    untrusted(undefined, sentCode(1200))
    render(<CodeGate />)

    const input = await field()
    await waitFor(
      () => expect(signOut).toHaveBeenCalledWith({ callbackUrl: '/auth/c/login?reason=code-expired' }),
      { timeout: 4000 }
    )
    // It stopped accepting input, and asked to leave only once.
    expect(input).toBeDisabled()
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1200))
    })
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('shows a live countdown from the expiry the server gave', async () => {
    untrusted(undefined, sentCode(300000))
    render(<CodeGate />)

    expect(await screen.findByText(/expires in (4:5\d|5:00)/i)).toBeInTheDocument()
  })

  it('does not offer a new code until the resend window has passed', async () => {
    untrusted()
    render(<CodeGate />)

    await field()
    expect(screen.getByRole('button', { name: /send a new code/i })).toBeDisabled()
  })
})

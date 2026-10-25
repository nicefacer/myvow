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

// ---------------------------------------------------------------------------
// STEP_UP mode (`?purpose=step-up`): a signed-in member re-confirming before a
// safety gate reopens. It shares the input, countdown and error branches with
// LOGIN and differs in six policies (see POLICY in CodeGate). Each test below
// pins one of them, because the dangerous bug is a STEP_UP path quietly taking
// a LOGIN branch: signing a member out mid-crisis, or letting a remembered
// browser satisfy the step-up.
// ---------------------------------------------------------------------------

/** A same-origin path as the opaque token middleware and the callers carry. */
const tokenFor = (path: string) =>
  btoa(path).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

const stepUpSearch = (extra: Record<string, string> = {}) =>
  new URLSearchParams({ purpose: 'step-up', next: tokenFor('/chatrestore/chat'), ...extra }).toString()

/** A signed-in member, a browser that LOGIN would have trusted, and a code in the mail. */
function stepUpFetch(verify?: Handler, requestReply: Reply = sentCode()) {
  mockFetch({
    '/api/auth/device/check': { body: { trusted: true } },
    '/api/auth/code/request': requestReply,
    ...(verify ? { '/api/auth/code/verify': verify } : {}),
  })
}

const bodyOf = (path: string, n = 0) => JSON.parse(String(callsTo(path)[n][1]?.body))

describe('CodeGate step-up: policy 1 and 2, purpose and the device', () => {
  it('never consults the device, so a remembered browser cannot satisfy a step-up', async () => {
    mockSearch = stepUpSearch()
    stepUpFetch({ body: { verified: true } })
    render(<CodeGate />)

    // The entry field appears: a code was requested rather than the gate skipped.
    await field()
    expect(callsTo('/api/auth/device/check')).toHaveLength(0)
    expect(callsTo('/api/auth/code/request')).toHaveLength(1)
    expect(update).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
  })

  it('still never consults the device under React strict mode', async () => {
    mockSearch = stepUpSearch()
    stepUpFetch()
    render(
      <StrictMode>
        <CodeGate />
      </StrictMode>
    )

    await field()
    expect(callsTo('/api/auth/device/check')).toHaveLength(0)
    expect(callsTo('/api/auth/code/request')).toHaveLength(1)
  })

  it('asks for, and redeems, a STEP_UP code', async () => {
    mockSearch = stepUpSearch()
    stepUpFetch({ body: { verified: true } })
    render(<CodeGate />)

    type(await field(), '123456')
    confirm()
    await waitFor(() => expect(update).toHaveBeenCalled())

    expect(bodyOf('/api/auth/code/request')).toEqual({ purpose: 'STEP_UP' })
    expect(bodyOf('/api/auth/code/verify').purpose).toBe('STEP_UP')
  })
})

describe('CodeGate step-up: policy 3, remembering', () => {
  it('never sends remember, even when the URL asks for it', async () => {
    mockSearch = stepUpSearch({ remember: '1' })
    stepUpFetch({ body: { verified: true } })
    render(<CodeGate />)

    type(await field(), '123456')
    confirm()
    await waitFor(() => expect(update).toHaveBeenCalled())

    const body = bodyOf('/api/auth/code/verify')
    expect(body).toEqual({ purpose: 'STEP_UP', code: '123456' })
    expect(Object.keys(body)).not.toContain('remember')
  })
})

describe('CodeGate step-up: policy 4, a dead code does not end the session', () => {
  it('expiry at zero: no sign-out, says so, and offers another code at once', async () => {
    mockSearch = stepUpSearch()
    stepUpFetch(undefined, sentCode(1200))
    render(<CodeGate />)

    const input = await field()
    expect(await screen.findByText(/that code has expired\. request a new one below/i, {}, { timeout: 4000 })).toBeInTheDocument()

    expect(input).toBeDisabled()
    expect(screen.queryByText(/sign in again/i)).not.toBeInTheDocument()
    const resend = screen.getByRole('button', { name: /send a new code/i })
    expect(resend).toBeEnabled()
    // It stays that way: not signed out a tick later either.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1200))
    })
    expect(signOut).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()

    // Another code revives the form, and asks for the same purpose.
    stepUpFetch(undefined, sentCode(300000))
    fireEvent.click(resend)
    await waitFor(() => expect(input).toBeEnabled())
    expect(bodyOf('/api/auth/code/request')).toEqual({ purpose: 'STEP_UP' })
    expect(signOut).not.toHaveBeenCalled()
  })

  it.each([
    ['expired', /that code has expired\. request a new one below/i],
    ['locked_out', /too many attempts on that code\. request a new one below/i],
  ])('%s from the server: stays signed in, says what to do, offers another code', async (reason, pattern) => {
    mockSearch = stepUpSearch()
    stepUpFetch(wrong(reason, 'Sign in again to get a new one.'))
    render(<CodeGate />)

    const input = await field()
    type(input, '333333')
    confirm()

    expect(await screen.findByText(pattern)).toBeInTheDocument()
    // The route's "Sign in again" would promise something this page never does.
    expect(screen.queryByText(/sign in again/i)).not.toBeInTheDocument()
    expect(signOut).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /send a new code/i })).toBeEnabled()
    expect(input.value).toBe('')
  })

  it('a wrong code still just stays on the page, as in LOGIN', async () => {
    mockSearch = stepUpSearch()
    stepUpFetch(wrong('mismatch', 'That code did not match. Please check the digits and try again.'))
    render(<CodeGate />)

    type(await field(), '000000')
    confirm()

    expect(await screen.findByText(/did not match/i)).toBeInTheDocument()
    expect(signOut).not.toHaveBeenCalled()
  })
})

describe('CodeGate step-up: policy 5, where success goes', () => {
  it('lands on next, not on the welcome page', async () => {
    mockSearch = stepUpSearch()
    stepUpFetch({ body: { verified: true } })
    render(<CodeGate />)

    type(await field(), '123456')
    confirm()

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/chatrestore/chat'))
    expect(update).toHaveBeenCalled()
    for (const [target] of replace.mock.calls) {
      expect(String(target)).not.toContain('/auth/welcome')
      expect(String(target)).not.toContain('123456')
    }
  })

  it('keeps the query on the page it returns to', async () => {
    mockSearch = new URLSearchParams({
      purpose: 'step-up',
      next: tokenFor('/chatrestore/chat?thread=7'),
    }).toString()
    stepUpFetch({ body: { verified: true } })
    render(<CodeGate />)

    type(await field(), '123456')
    confirm()

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/chatrestore/chat?thread=7'))
  })

  // The crisis screen sends its members back through /api/chatrestore/resume,
  // which is a route handler. A client transition to something that is not a
  // page is version-dependent, and a member who has just entered the right code
  // must not depend on it, so an API target is a full page load instead.
  it('loads an API target with a full page load, never a client transition', async () => {
    mockSearch = new URLSearchParams({
      purpose: 'step-up',
      next: tokenFor('/api/chatrestore/resume?to=%2Fchatrestore%2Fchat'),
    }).toString()
    stepUpFetch({ body: { verified: true } })
    // jsdom cannot navigate; it reports the attempt, which is how a full page
    // load shows up here.
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {})
    try {
      render(<CodeGate />)
      type(await field(), '123456')
      confirm()

      await waitFor(() => expect(update).toHaveBeenCalled())
      await waitFor(() =>
        expect(
          consoleError.mock.calls.some((c) => /not implemented: navigation/i.test(String(c[0])))
        ).toBe(true)
      )
      expect(replace).not.toHaveBeenCalled()
    } finally {
      consoleError.mockRestore()
    }
  })

  it('falls back to the welcome page when there is no next', async () => {
    mockSearch = 'purpose=step-up'
    stepUpFetch({ body: { verified: true } })
    render(<CodeGate />)

    type(await field(), '123456')
    confirm()

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/auth/welcome'))
  })

  it.each([
    ['protocol-relative', '//evil.example/x'],
    ['absolute', 'https://evil.example/x'],
    ['backslash', '/\\evil.example'],
    ['javascript', 'javascript:alert(1)'],
  ])('a hostile next (%s) falls back instead of redirecting off-origin', async (_name, hostile) => {
    mockSearch = new URLSearchParams({ purpose: 'step-up', next: tokenFor(hostile) }).toString()
    stepUpFetch({ body: { verified: true } })
    render(<CodeGate />)

    type(await field(), '123456')
    confirm()

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/auth/welcome'))
    for (const [target] of replace.mock.calls) expect(String(target)).not.toContain('evil')
  })

  it('a next that is not a token at all falls back too', async () => {
    mockSearch = 'purpose=step-up&next=!!!not-base64!!!'
    stepUpFetch({ body: { verified: true } })
    render(<CodeGate />)

    type(await field(), '123456')
    confirm()

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/auth/welcome'))
  })
})

describe('CodeGate step-up: policy 6, what the page says', () => {
  it('says what is happening, and keeps the warning about the code', async () => {
    mockSearch = stepUpSearch()
    stepUpFetch()
    render(<CodeGate />)

    await field()
    expect(screen.getByRole('heading')).toHaveTextContent(/confirm it is you to continue where you left off/i)
    expect(screen.queryByText(/step 2 of 2/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/your password checked out/i)).not.toBeInTheDocument()
    expect(screen.getByText(/spam/i)).toBeInTheDocument()
    expect(screen.getByText(/will never ask you for this code/i)).toBeInTheDocument()
  })

  it('LOGIN keeps its own words', async () => {
    untrusted()
    render(<CodeGate />)

    await field()
    expect(screen.getByText(/step 2 of 2/i)).toBeInTheDocument()
    expect(screen.getByRole('heading')).toHaveTextContent(/enter your code/i)
  })
})

describe('CodeGate step-up: reading purpose from the query', () => {
  it.each([
    ['STEP_UP'],
    ['step_up'],
    ['Step-Up'],
    ['step-up '],
    [' step-up'],
    ['stepup'],
    ['LOGIN'],
    ['login'],
    ['admin'],
    ['STEP_UP&purpose=x'],
    [''],
  ])('purpose=%j is LOGIN: the device is checked and LOGIN is posted', async (value) => {
    mockSearch = new URLSearchParams({ purpose: value }).toString()
    mockFetch({
      '/api/auth/device/check': { body: { trusted: false } },
      '/api/auth/code/request': sentCode(),
      '/api/auth/code/verify': { body: { verified: true } },
    })
    render(<CodeGate />)

    type(await field(), '123456')
    confirm()
    await waitFor(() => expect(update).toHaveBeenCalled())

    expect(callsTo('/api/auth/device/check')).toHaveLength(1)
    expect(bodyOf('/api/auth/code/request')).toEqual({ purpose: 'LOGIN' })
    expect(bodyOf('/api/auth/code/verify').purpose).toBe('LOGIN')
    expect(replace).toHaveBeenCalledWith('/auth/welcome')
  })

  it('no purpose at all is LOGIN', async () => {
    mockSearch = ''
    untrusted({ body: { verified: true } })
    render(<CodeGate />)

    await field()
    expect(callsTo('/api/auth/device/check')).toHaveLength(1)
    expect(bodyOf('/api/auth/code/request')).toEqual({ purpose: 'LOGIN' })
  })

  it('a step-up with no session at all goes to the member login', async () => {
    mockSearch = stepUpSearch()
    mockFetch({ '/api/auth/code/request': { status: 401, body: { error: 'Unauthorized' } } })
    render(<CodeGate />)

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/auth/c/login'))
    expect(callsTo('/api/auth/device/check')).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// Review fixes on the step-up round.
// ---------------------------------------------------------------------------

describe('CodeGate: a session that lapses before the code is requested', () => {
  it.each([
    ['COACH', '/auth/o/login'],
    ['STAFF', '/auth/s/login'],
    ['ADMIN', '/auth/d/login'],
    [undefined, '/auth/c/login'],
  ])('LOGIN, role %s: a 401 on the request returns to %s', async (role, login) => {
    // The device check already answered (not trusted), so the session had a
    // role a moment ago; the member must not land on the wrong portal.
    mockRole = role
    untrusted(undefined, { status: 401, body: { error: 'Unauthorized' } })
    render(<CodeGate />)

    await waitFor(() => expect(replace).toHaveBeenCalledWith(login))
    expect(screen.queryByText(/unauthorized/i)).not.toBeInTheDocument()
  })

  it('step-up, role STAFF: a 401 on the request returns to the staff login', async () => {
    mockRole = 'STAFF'
    mockSearch = stepUpSearch()
    mockFetch({ '/api/auth/code/request': { status: 401, body: { error: 'Unauthorized' } } })
    render(<CodeGate />)

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/auth/s/login'))
  })
})

describe('CodeGate: the sign-out offer is declared by each mode', () => {
  it('LOGIN keeps its wording', async () => {
    untrusted()
    render(<CodeGate />)

    await field()
    expect(screen.getByRole('button', { name: /^not you\? sign out$/i })).toBeInTheDocument()
  })

  it('step-up still offers it, and says it is the whole session that ends', async () => {
    mockRole = 'ADMIN'
    mockSearch = stepUpSearch()
    stepUpFetch()
    render(<CodeGate />)

    await field()
    const out = screen.getByRole('button', { name: /^not you\? sign out of myvow$/i })
    fireEvent.click(out)
    expect(signOut).toHaveBeenCalledWith({ callbackUrl: '/auth/d/login' })
  })
})

describe('CodeGate: an account that is refused outright', () => {
  it('LOGIN: says so and offers no retry', async () => {
    untrusted(undefined, { status: 403, body: { error: 'This account cannot sign in.' } })
    render(<CodeGate />)

    expect(await screen.findByRole('alert')).toHaveTextContent('This account cannot sign in.')
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/verification code/i)).not.toBeInTheDocument()
    // The way out is still there.
    expect(screen.getByRole('button', { name: /sign out/i })).toBeInTheDocument()
    expect(callsTo('/api/auth/code/request')).toHaveLength(1)
  })

  it('step-up: does not tell a signed-in member that she cannot sign in', async () => {
    mockSearch = stepUpSearch()
    stepUpFetch(undefined, { status: 403, body: { error: 'This account cannot sign in.' } })
    render(<CodeGate />)

    expect(await screen.findByRole('alert')).toHaveTextContent(/cannot send a confirmation code/i)
    expect(screen.queryByText(/cannot sign in/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument()
    expect(callsTo('/api/auth/code/request')).toHaveLength(1)
    expect(callsTo('/api/auth/device/check')).toHaveLength(0)
  })

  it('a 503 is still retryable, because that one can pass', async () => {
    mockSearch = stepUpSearch()
    stepUpFetch(undefined, { status: 503, body: { error: 'We could not send your code just now.' } })
    render(<CodeGate />)

    expect(await screen.findByRole('button', { name: /try again/i })).toBeInTheDocument()
  })
})

describe('CodeGate step-up: the countdown after expiry', () => {
  it('stops showing a countdown next to the resend, and shows it again for the next code', async () => {
    mockSearch = stepUpSearch()
    stepUpFetch(undefined, sentCode(1200))
    render(<CodeGate />)

    await field()
    await screen.findByText(/that code has expired/i, {}, { timeout: 4000 })
    expect(screen.queryByText(/expires in/i)).not.toBeInTheDocument()

    stepUpFetch(undefined, sentCode(300000))
    fireEvent.click(screen.getByRole('button', { name: /send a new code/i }))
    expect(await screen.findByText(/expires in (4:5\d|5:00)/i)).toBeInTheDocument()
  })
})

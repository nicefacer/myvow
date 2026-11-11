/**
 * LoginForm: an outage and a wrong password read differently.
 *
 * The form used to render every signIn() failure as "That email and password
 * combination was not recognised". When the database was unreachable that
 * sentence was simply false, and it is the reason a Postgres outage was
 * debugged as an auth bug: the only thing the app said pointed at the member's
 * credentials.
 *
 * 'ServiceUnavailable' is a WIRE VALUE. authorize() throws it, NextAuth v4
 * copies a thrown message into `?error=` on the redirect, and signIn() hands
 * it back as res.error. It is asserted as a literal here and as a literal in
 * __tests__/auth-credentials-system-errors.test.ts -- pinned independently
 * from both ends, so renaming it on one side fails the other side's test
 * rather than silently going back to blaming the password.
 *
 * What must NOT change: a genuinely wrong password still gets the unchanged
 * message, and neither path reveals whether the account exists.
 */
import { useEffect } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LoginForm } from '@/components/auth/LoginForm'

const push = jest.fn()
const toast = jest.fn()
let signInResult: { error: string | null } = { error: null }

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: jest.fn() }),
  useSearchParams: () => new URLSearchParams(''),
}))
jest.mock('next-auth/react', () => ({
  signIn: jest.fn(async () => signInResult),
}))
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast }) }))
// The captcha is not under test: report it unavailable so the form submits.
jest.mock('@/components/auth/CapCaptcha', () => ({
  resetCap: jest.fn(),
  CapCaptcha: ({ onUnavailable }: { onUnavailable?: (u: boolean) => void }) => {
    useEffect(() => onUnavailable?.(true), [onUnavailable])
    return null
  },
}))

beforeEach(() => {
  jest.clearAllMocks()
  signInResult = { error: null }
  global.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({}),
  }) as Response) as unknown as typeof fetch
})

/** Fills the form and submits it, then waits for the attempt to settle. */
async function attemptSignIn(): Promise<void> {
  render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" trustDays={30} />)
  fireEvent.change(screen.getByLabelText(/email address/i), {
    target: { value: 'member@example.invalid' },
  })
  fireEvent.change(screen.getByLabelText(/^password$/i), {
    target: { value: 'hunter2hunter2' },
  })
  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))
  await waitFor(() => expect(toast).toHaveBeenCalled())
}

/** Everything the member is shown, as one searchable string. */
function shownText(): string {
  return JSON.stringify(toast.mock.calls)
}

describe('LoginForm: a system failure', () => {
  beforeEach(() => {
    signInResult = { error: 'ServiceUnavailable' }
  })

  it('does not tell the member their password was wrong', async () => {
    await attemptSignIn()
    expect(shownText()).not.toMatch(/not recognised|not recognized/i)
  })

  it('says the fault is ours and can be retried', async () => {
    await attemptSignIn()
    expect(shownText()).toMatch(/again/i)
  })

  it('does not hand off to the code page', async () => {
    await attemptSignIn()
    // Failing closed is the unchanged half of the contract.
    expect(push).not.toHaveBeenCalled()
  })
})

describe('LoginForm: a genuinely wrong password', () => {
  beforeEach(() => {
    signInResult = { error: 'CredentialsSignin' }
  })

  it('keeps the unchanged "not recognised" wording', async () => {
    await attemptSignIn()
    expect(shownText()).toMatch(/not recognised/i)
  })

  it('does not say the service is at fault', async () => {
    await attemptSignIn()
    expect(shownText()).not.toMatch(/our (end|side)|went wrong/i)
  })

  it('does not reveal whether the account exists', async () => {
    await attemptSignIn()
    expect(shownText()).not.toMatch(/no account|unknown address|does not exist/i)
  })

  it('does not hand off to the code page', async () => {
    await attemptSignIn()
    expect(push).not.toHaveBeenCalled()
  })
})

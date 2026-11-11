import { useEffect } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LoginForm } from '@/components/auth/LoginForm'
import { writeCookieChoice } from '@/lib/cookie-consent'

const push = jest.fn()
let mockSearch = ''

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: jest.fn() }),
  useSearchParams: () => new URLSearchParams(mockSearch),
}))
jest.mock('next-auth/react', () => ({
  signIn: jest.fn(async () => ({ error: null })),
}))
jest.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: jest.fn() }) }))
// The captcha is not what is under test: report it unavailable so the form submits.
jest.mock('@/components/auth/CapCaptcha', () => ({
  resetCap: jest.fn(),
  CapCaptcha: ({ onUnavailable }: { onUnavailable?: (u: boolean) => void }) => {
    useEffect(() => onUnavailable?.(true), [onUnavailable])
    return null
  },
}))

/**
 * The remember-device box now needs TWO permissions: server policy
 * (`trustDays > 0`) and the viewer's cookie choice. `myvow_device` is not
 * strictly necessary -- the site signs you in without it -- so it may not be
 * set before consent. Tests about the box therefore have to grant consent
 * first, which is what this does.
 */
function acceptCookies() {
  writeCookieChoice('accepted')
}

beforeEach(() => {
  jest.clearAllMocks()
  // No leaked consent between cases: undecided is the default state a real
  // first-time visitor arrives in.
  window.localStorage.clear()
  mockSearch = ''
  global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }) as Response) as unknown as typeof fetch
})

async function signIn() {
  fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'a@example.com' } })
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'hunter2hunter2' } })
  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))
  await waitFor(() => expect(push).toHaveBeenCalled())
  return String(push.mock.calls[0][0])
}

describe('LoginForm: the hand-off to the code page', () => {
  it('goes to /auth/verify and does NOT remember this device unless asked', async () => {
    acceptCookies()
    render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" trustDays={30} />)
    expect(screen.getByLabelText(/remember this device/i)).not.toBeChecked()
    expect(await signIn()).toBe('/auth/verify?remember=0')
  })

  it('remembers the device only when the member ticks the box', async () => {
    acceptCookies()
    render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" trustDays={30} />)
    fireEvent.click(screen.getByLabelText(/remember this device/i))
    expect(await signIn()).toBe('/auth/verify?remember=1')
  })

  // The window is server policy (AUTH_TRUSTED_DEVICE_DAYS); the label is derived
  // from what the server reports and cannot promise a number it does not use.
  it('states the configured window, not a hardcoded one', () => {
    acceptCookies()
    const { unmount } = render(<LoginForm title="Member Portal" callbackUrl="/x" trustDays={7} />)
    expect(screen.getByLabelText('Remember this device for 7 days')).toBeInTheDocument()
    unmount()
    render(<LoginForm title="Member Portal" callbackUrl="/x" trustDays={1} />)
    expect(screen.getByLabelText('Remember this device for 1 day')).toBeInTheDocument()
  })

  it('offers no checkbox until the viewer has answered the cookie dialog', async () => {
    // Undecided is not consent. Offering the box while the dialog is still up
    // asking would make the dialog decorative.
    render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" trustDays={30} />)
    expect(screen.queryByLabelText(/remember this device/i)).not.toBeInTheDocument()
    expect(await signIn()).toBe('/auth/verify?remember=0')
  })

  it('offers no checkbox when the viewer declined, and never asks to remember', async () => {
    writeCookieChoice('declined')
    render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" trustDays={30} />)
    expect(screen.queryByLabelText(/remember this device/i)).not.toBeInTheDocument()
    // The decline has to reach the server too: a stale tick must not survive it.
    expect(await signIn()).toBe('/auth/verify?remember=0')
  })

  it('stops offering it if the viewer declines after accepting', async () => {
    acceptCookies()
    render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" trustDays={30} />)
    expect(screen.getByLabelText(/remember this device/i)).toBeInTheDocument()
    writeCookieChoice('declined')
    await waitFor(() =>
      expect(screen.queryByLabelText(/remember this device/i)).not.toBeInTheDocument()
    )
  })

  it('offers no checkbox at all when device trust is off, and never asks to remember', async () => {
    acceptCookies()
    render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" trustDays={0} />)
    expect(screen.queryByLabelText(/remember this device/i)).not.toBeInTheDocument()
    expect(await signIn()).toBe('/auth/verify?remember=0')
  })

  it('offers no checkbox when the page does not say how long, rather than promising a number', () => {
    render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" />)
    expect(screen.queryByLabelText(/remember this device/i)).not.toBeInTheDocument()
  })

  it('carries the requested page as an opaque token, never as a readable path', async () => {
    mockSearch = 'callbackUrl=%2Fcoach%2Fprovider-dashboard'
    render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" />)

    const target = await signIn()
    const url = new URL(target, 'http://localhost')
    expect(url.pathname).toBe('/auth/verify')
    expect(url.searchParams.get('next')).toBeTruthy()
    expect(url.searchParams.get('remember')).toBe('0')
    expect(target).not.toContain('coach')
  })

  it('no longer offers a passkey sign-in', () => {
    render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" />)
    expect(screen.queryByText(/passkey/i)).not.toBeInTheDocument()
  })
})

describe('LoginForm: the registration prompt', () => {
  it('shows a real apostrophe, not an entity or mojibake', () => {
    render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" registerHref="/register" />)
    // Checked by code point (U+2019), because non-ASCII is mangled in source here.
    const text = screen.getByText(/have an account\?/).textContent ?? ''
    expect(text.charCodeAt(text.indexOf('Don') + 3)).toBe(0x2019)
  })
})

describe('LoginForm: telling a member why they are back here', () => {
  it('says the code expired', () => {
    mockSearch = 'reason=code-expired'
    render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" />)
    expect(screen.getByRole('status')).toHaveTextContent(/code expired/i)
  })

  it('says there were too many attempts', () => {
    mockSearch = 'reason=code-locked'
    render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" />)
    expect(screen.getByRole('status')).toHaveTextContent(/too many attempts/i)
  })

  it('shows nothing for no marker, an unknown one, or one named after an object property', () => {
    for (const search of ['', 'reason=whatever', 'reason=constructor', 'reason=__proto__']) {
      mockSearch = search
      const { unmount } = render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" />)
      expect(screen.queryByRole('status')).not.toBeInTheDocument()
      unmount()
    }
  })
})

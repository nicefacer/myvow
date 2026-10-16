import { useEffect } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LoginForm } from '@/components/auth/LoginForm'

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

beforeEach(() => {
  jest.clearAllMocks()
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
  it('goes to /auth/verify and remembers this device by default', async () => {
    render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" />)
    expect(await signIn()).toBe('/auth/verify?remember=1')
  })

  it('does not remember the device when the member unticks the box', async () => {
    render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" />)
    fireEvent.click(screen.getByLabelText(/remember this device/i))
    expect(await signIn()).toBe('/auth/verify?remember=0')
  })

  it('carries the requested page as an opaque token, never as a readable path', async () => {
    mockSearch = 'callbackUrl=%2Fcoach%2Fprovider-dashboard'
    render(<LoginForm title="Member Portal" callbackUrl="/client/dashboard" />)

    const target = await signIn()
    const url = new URL(target, 'http://localhost')
    expect(url.pathname).toBe('/auth/verify')
    expect(url.searchParams.get('next')).toBeTruthy()
    expect(url.searchParams.get('remember')).toBe('1')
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

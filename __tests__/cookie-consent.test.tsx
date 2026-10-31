/**
 * The cookie dialog, and the thing that makes its Decline button real.
 *
 * The premise of the Cookie Preferences page is that this application sets no
 * analytics, advertising or tracking cookie, so a conventional consent panel
 * would have had nothing behind its switches. A dialog added on top of that
 * premise is only defensible if declining actually prevents something, and the
 * one thing it can prevent is the trusted-device cookie.
 *
 * So the assertion that matters most in this file is the last one: LoginForm
 * must not offer the box that mints `myvow_device` unless the viewer accepted.
 * If that gate is ever removed, the dialog becomes decorative and the page
 * starts lying -- and every other test here would still pass.
 */
import { render, screen, act } from '@testing-library/react'
import { readFileSync } from 'fs'
import path from 'path'
import {
  COOKIE_CHOICE_KEY,
  clearCookieChoice,
  optionalCookiesAllowed,
  readCookieChoice,
  writeCookieChoice,
} from '@/lib/cookie-consent'
import { CookieConsent } from '@/components/legal/CookieConsent'
import { CookieChoiceControls } from '@/components/legal/CookieChoiceControls'

beforeEach(() => {
  window.localStorage.clear()
})

describe('the stored choice', () => {
  it('is absent until something is recorded', () => {
    expect(readCookieChoice()).toBeNull()
  })

  it('round-trips accept and decline', () => {
    writeCookieChoice('accepted')
    expect(readCookieChoice()).toBe('accepted')
    writeCookieChoice('declined')
    expect(readCookieChoice()).toBe('declined')
  })

  it('can be forgotten, so the dialog asks again', () => {
    writeCookieChoice('accepted')
    clearCookieChoice()
    expect(readCookieChoice()).toBeNull()
  })

  it('ignores a value it did not write', () => {
    // Anyone can type into localStorage. A junk value must not be read as consent.
    window.localStorage.setItem(COOKIE_CHOICE_KEY, 'yes-please')
    expect(readCookieChoice()).toBeNull()
    expect(optionalCookiesAllowed()).toBe(false)
  })

  it('treats undecided as not allowed', () => {
    expect(optionalCookiesAllowed()).toBe(false)
    writeCookieChoice('declined')
    expect(optionalCookiesAllowed()).toBe(false)
    writeCookieChoice('accepted')
    expect(optionalCookiesAllowed()).toBe(true)
  })

  it('survives an unreadable store rather than throwing', () => {
    // A private window, blocked site data, a preview, a thumbnail capture: the
    // accessor itself can throw, and a legal page may not crash because of it.
    // jsdom's localStorage methods are not spy-able own properties, so the
    // whole object is swapped for a throwing one and put back afterwards.
    const real = window.localStorage
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem() {
          throw new Error('site data blocked')
        },
        setItem() {
          throw new Error('site data blocked')
        },
        removeItem() {
          throw new Error('site data blocked')
        },
      },
    })

    expect(() => readCookieChoice()).not.toThrow()
    expect(readCookieChoice()).toBeNull()
    expect(optionalCookiesAllowed()).toBe(false)
    // Writing must not throw out of a click handler either.
    expect(() => writeCookieChoice('accepted')).not.toThrow()

    Object.defineProperty(window, 'localStorage', { configurable: true, value: real })
  })
})

describe('the dialog', () => {
  it('asks the viewer who has not answered', () => {
    render(<CookieConsent />)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Accept' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Decline' })).toBeInTheDocument()
  })

  it('does not ask again once answered', () => {
    writeCookieChoice('declined')
    render(<CookieConsent />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('disappears when answered, and records the answer', () => {
    render(<CookieConsent />)
    act(() => {
      screen.getByRole('button', { name: 'Decline' }).click()
    })
    expect(readCookieChoice()).toBe('declined')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('states what it cannot offer a choice about', () => {
    render(<CookieConsent />)
    // The honest part: strictly necessary cookies are not refusable, and
    // saying so beats a banner implying they are.
    expect(screen.getByText(/cannot be switched off/i)).toBeInTheDocument()
    expect(screen.getByText(/no analytics, advertising or cross-site tracking/i)).toBeInTheDocument()
  })

  it('names the one thing Decline actually prevents', () => {
    render(<CookieConsent />)
    expect(screen.getByText(/remembering this device/i)).toBeInTheDocument()
    expect(screen.getByText(/we will never set it/i)).toBeInTheDocument()
  })

  it('does not trap the viewer: it is a non-modal dialog', () => {
    render(<CookieConsent />)
    // A cookie notice that blocks the page is hostile here in particular --
    // somebody arriving in a crisis must reach the crisis guidance first.
    expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-modal', 'true')
  })
})

describe('the control on the Cookie Preferences page', () => {
  it('says where the viewer stands before offering to change it', () => {
    render(<CookieChoiceControls />)
    expect(screen.getByText(/have not answered yet/i)).toBeInTheDocument()
  })

  it('reports an acceptance, and what it means', () => {
    writeCookieChoice('accepted')
    render(<CookieChoiceControls />)
    expect(screen.getByText(/You accepted the optional cookie/i)).toBeInTheDocument()
    expect(screen.getByText(/still unticked unless you tick it/i)).toBeInTheDocument()
  })

  it('reports a decline, and names the cookie that is never set', () => {
    writeCookieChoice('declined')
    render(<CookieChoiceControls />)
    expect(screen.getByText(/You declined the optional cookie/i)).toBeInTheDocument()
    expect(screen.getByText(/myvow_device is never set/i)).toBeInTheDocument()
  })

  it('lets the viewer change their mind', () => {
    writeCookieChoice('declined')
    render(<CookieChoiceControls />)
    act(() => {
      screen.getByRole('button', { name: /Accept the optional cookie/i }).click()
    })
    expect(readCookieChoice()).toBe('accepted')
  })

  it('admits the choice is per browser rather than implying it is account-wide', () => {
    render(<CookieChoiceControls />)
    expect(screen.getByText(/this browser on this site only/i)).toBeInTheDocument()
  })
})

describe('the sign-in form obeys the choice', () => {
  const source = readFileSync(
    path.join(process.cwd(), 'src', 'components', 'auth', 'LoginForm.tsx'),
    'utf8'
  )

  /**
   * Asserted on the source rather than by rendering LoginForm, which needs
   * next-auth, the router, the toaster and a captcha to mount. What has to be
   * true is structural: the checkbox and the value sent to the verification
   * handoff are both behind the consent gate, not just one of them.
   */
  it('gates the remember-device checkbox on the cookie choice', () => {
    expect(source).toContain('useCookieChoice')
    expect(source).toMatch(/trustDays > 0 && ready && choice === 'accepted'/)
    expect(source).toContain('{offerRemember ? (')
  })

  it('gates the value it sends to the verification handoff too', () => {
    // Without this, a stale `remember` state could still ask the server to
    // mint the cookie the viewer declined.
    expect(source).toMatch(/handoff\.set\('remember', offerRemember && remember/)
  })

  it('no longer decides on server policy alone', () => {
    expect(source).not.toMatch(/\{trustDays > 0 \? \(/)
    expect(source).not.toMatch(/handoff\.set\('remember', trustDays > 0 && remember/)
  })
})

describe('the dialog is mounted where it can be seen', () => {
  it('sits on the root layout, so it reaches the auth pages and the subdomains', () => {
    const root = readFileSync(path.join(process.cwd(), 'src', 'app', 'layout.tsx'), 'utf8')
    expect(root).toContain('<CookieConsent />')
  })
})

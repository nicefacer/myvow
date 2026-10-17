import { render, screen, fireEvent } from '@testing-library/react'
import { CrisisLock } from '@/components/chatrestore/CrisisLock'
import { decodeNext } from '@/lib/callback-url'

describe('CrisisLock', () => {
  it('announces itself as a modal alert dialog', () => {
    render(<CrisisLock onUnlocked={() => {}} />)
    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
  })

  // The disclosure users certify they have read says the screen "cannot be
  // dismissed by continuing to type". A full-cover fixed layer above the chat
  // is what makes that true rather than aspirational.
  it('covers the whole viewport above the conversation', () => {
    render(<CrisisLock onUnlocked={() => {}} />)
    const dialog = screen.getByRole('alertdialog')
    expect(dialog.className).toMatch(/fixed/)
    expect(dialog.className).toMatch(/inset-0/)
  })

  it('shows all three numbers the disclosure names', () => {
    render(<CrisisLock onUnlocked={() => {}} />)
    expect(screen.getByText(/911/)).toBeInTheDocument()
    expect(screen.getByText(/988/)).toBeInTheDocument()
    expect(screen.getByText(/1-800-799-7233/)).toBeInTheDocument()
  })

  it('makes every number tappable on a phone', () => {
    render(<CrisisLock onUnlocked={() => {}} />)
    const links = screen.getAllByRole('link')
    expect(links.length).toBeGreaterThanOrEqual(3)
    for (const link of links) {
      expect(link.getAttribute('href')).toMatch(/^tel:/)
    }
  })

  it('states plainly that the app cannot send help', () => {
    render(<CrisisLock onUnlocked={() => {}} />)
    expect(screen.getByText(/not an emergency service/i)).toBeInTheDocument()
  })

  // This screen renders inside MyVow and inside ChatRestore. Naming either one
  // would be wrong half the time, in a crisis, on the screen that matters most.
  it('names neither product, so it reads correctly on both', () => {
    const { container } = render(<CrisisLock onUnlocked={() => {}} />)
    expect(container.textContent).not.toMatch(/MyVow|ChatRestore/)
  })

  // The lock is not dismissible by a button. The only way back is a code,
  // so someone holding the unlocked phone cannot tap past it and read on.
  it('offers no way to dismiss without verifying', () => {
    render(<CrisisLock onUnlocked={() => {}} />)
    expect(screen.queryByRole('button', { name: /i am safe|dismiss|close|not now/i })).toBeNull()
  })

  it('offers exactly one action, and it is a verification code', () => {
    render(<CrisisLock onUnlocked={() => {}} />)
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0]).toHaveAccessibleName(/verification code/i)
  })

  it('no longer speaks of a passkey anywhere a member can read', () => {
    const { container } = render(<CrisisLock onUnlocked={() => {}} />)
    expect(container.textContent).not.toMatch(/passkey/i)
  })

  // The ceremony is gone from this screen. Unlocking is a trip to the code
  // page's step-up mode, which never consults a remembered browser, and back
  // through the server route that reopens the conversation. Nothing here
  // reopens it, so nothing here can be tricked into it.
  describe('the unlock button', () => {
    it('goes to the step-up gate and returns through the server resume route', () => {
      const navigate = jest.fn()
      render(<CrisisLock navigate={navigate} />)
      fireEvent.click(screen.getByRole('button'))

      expect(navigate).toHaveBeenCalledTimes(1)
      const url = new URL(navigate.mock.calls[0][0], 'http://localhost')
      expect(url.pathname).toBe('/auth/verify')
      expect(url.searchParams.get('purpose')).toBe('step-up')
      // Opaque on the wire, and a path on this origin once decoded.
      const next = url.searchParams.get('next')!
      expect(next).not.toContain('resume')
      const back = new URL(decodeNext(next, '/fallback'), 'http://localhost')
      expect(back.pathname).toBe('/api/chatrestore/resume')
      // jsdom's address is '/', which is the page she is on.
      expect(back.searchParams.get('to')).toBe('/')
    })

    it('keeps the query string of the page she was on', () => {
      window.history.pushState({}, '', '/client/dashboard/chatrestore?thread=7')
      try {
        const navigate = jest.fn()
        render(<CrisisLock navigate={navigate} />)
        fireEvent.click(screen.getByRole('button'))
        const url = new URL(navigate.mock.calls[0][0], 'http://localhost')
        const back = new URL(decodeNext(url.searchParams.get('next'), '/fallback'), 'http://localhost')
        expect(back.searchParams.get('to')).toBe('/client/dashboard/chatrestore?thread=7')
      } finally {
        window.history.pushState({}, '', '/')
      }
    })

    it('does not call the unlock API or start any ceremony itself', () => {
      const fetchSpy = jest.fn(() => Promise.resolve({ ok: true, json: async () => ({ contacts: [] }) }))
      const original = global.fetch
      global.fetch = fetchSpy as unknown as typeof fetch
      try {
        render(<CrisisLock navigate={() => {}} />)
        fireEvent.click(screen.getByRole('button'))
        const urls = fetchSpy.mock.calls.map((c) => String((c as unknown[])[0]))
        expect(urls.some((u) => /unlock|passkey/.test(u))).toBe(false)
      } finally {
        global.fetch = original
      }
    })

    it('disables itself once pressed so a second tap cannot start a second code', () => {
      render(<CrisisLock navigate={() => {}} />)
      const button = screen.getByRole('button')
      fireEvent.click(button)
      expect(button).toBeDisabled()
    })
  })

  // The hotlines must never be behind the code: someone in real distress
  // has to be able to call for help without authenticating first.
  it('keeps the hotlines reachable without verifying', () => {
    render(<CrisisLock onUnlocked={() => {}} />)
    for (const link of screen.getAllByRole('link')) {
      expect(link).not.toBeDisabled()
      expect(link.getAttribute('href')).toMatch(/^tel:/)
    }
  })

  it('shows the reason when the server gave one', () => {
    render(<CrisisLock reason="Detected potential physical danger" onUnlocked={() => {}} />)
    expect(screen.getByText(/detected potential physical danger/i)).toBeInTheDocument()
  })

  it('renders without a reason', () => {
    expect(() => render(<CrisisLock onUnlocked={() => {}} />)).not.toThrow()
  })

  // A safety lock and the member's own panic reach this screen looking
  // identical on purpose, so nothing on it may be true of only one of them.
  // It used to say a member of the team had been notified: true of a lock,
  // false of a panic, where nobody is told anything.
  it('claims nobody was notified or is coming, which would be false after a panic', () => {
    const { container } = render(<CrisisLock onUnlocked={() => {}} />)
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/notif|alerted|contacted|our team|staff|someone|reviewer|counselor|on (its|their) way|will reach/i)
  })

  it('says what is true of both a lock and a panic: nothing was deleted', () => {
    render(<CrisisLock onUnlocked={() => {}} />)
    expect(
      screen.getByText('Nothing has been deleted. Your conversation will be here when you unlock it.')
    ).toBeInTheDocument()
  })

  it('renders the same words whether or not a reason is given', () => {
    // The chat route's refusal and the read guard both open this with '',
    // so a panic and a lock must not differ by a reason line either.
    const empty = render(<CrisisLock reason="" onUnlocked={() => {}} />).container.textContent
    const none = render(<CrisisLock onUnlocked={() => {}} />).container.textContent
    expect(empty).toBe(none)
  })
})

import { render, screen } from '@testing-library/react'
import { CrisisLock } from '@/components/chatrestore/CrisisLock'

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

  // The lock is not dismissible by a button. The only way back is the passkey,
  // so someone holding the unlocked phone cannot tap past it and read on.
  it('offers no way to dismiss without verifying', () => {
    render(<CrisisLock onUnlocked={() => {}} />)
    expect(screen.queryByRole('button', { name: /i am safe|dismiss|close|not now/i })).toBeNull()
  })

  it('offers exactly one action, and it is the passkey', () => {
    render(<CrisisLock onUnlocked={() => {}} />)
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0]).toHaveAccessibleName(/passkey/i)
  })

  // The hotlines must never be behind the passkey: someone in real distress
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

  it('tells the user a human has been notified', () => {
    render(<CrisisLock onUnlocked={() => {}} />)
    expect(screen.getByText(/has been notified/i)).toBeInTheDocument()
  })
})

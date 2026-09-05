import { render, screen, fireEvent } from '@testing-library/react'
import { CrisisLock } from '@/components/myvow-ai/CrisisLock'

describe('CrisisLock', () => {
  it('announces itself as a modal alert dialog', () => {
    render(<CrisisLock onAcknowledge={() => {}} />)
    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
  })

  // The disclosure users certify they have read says the screen "cannot be
  // dismissed by continuing to type". A full-cover fixed layer above the chat
  // is what makes that true rather than aspirational.
  it('covers the whole viewport above the conversation', () => {
    render(<CrisisLock onAcknowledge={() => {}} />)
    const dialog = screen.getByRole('alertdialog')
    expect(dialog.className).toMatch(/fixed/)
    expect(dialog.className).toMatch(/inset-0/)
  })

  it('shows all three numbers the disclosure names', () => {
    render(<CrisisLock onAcknowledge={() => {}} />)
    expect(screen.getByText(/911/)).toBeInTheDocument()
    expect(screen.getByText(/988/)).toBeInTheDocument()
    expect(screen.getByText(/1-800-799-7233/)).toBeInTheDocument()
  })

  it('makes every number tappable on a phone', () => {
    render(<CrisisLock onAcknowledge={() => {}} />)
    const links = screen.getAllByRole('link')
    expect(links.length).toBeGreaterThanOrEqual(3)
    for (const link of links) {
      expect(link.getAttribute('href')).toMatch(/^tel:/)
    }
  })

  it('states plainly that MyVow cannot send help', () => {
    render(<CrisisLock onAcknowledge={() => {}} />)
    expect(screen.getByText(/not an emergency service/i)).toBeInTheDocument()
  })

  // A lock with no exit would trap someone whose message tripped the detector
  // by accident, and being unable to reach help is its own harm.
  it('offers one deliberate way back', () => {
    const onAcknowledge = jest.fn()
    render(<CrisisLock onAcknowledge={onAcknowledge} />)
    fireEvent.click(screen.getByRole('button', { name: /i am safe right now/i }))
    expect(onAcknowledge).toHaveBeenCalledTimes(1)
  })

  it('shows the reason when the server gave one', () => {
    render(<CrisisLock reason="Detected potential physical danger" onAcknowledge={() => {}} />)
    expect(screen.getByText(/detected potential physical danger/i)).toBeInTheDocument()
  })

  it('renders without a reason', () => {
    expect(() => render(<CrisisLock onAcknowledge={() => {}} />)).not.toThrow()
  })

  it('tells the user a human has been notified', () => {
    render(<CrisisLock onAcknowledge={() => {}} />)
    expect(screen.getByText(/has been notified/i)).toBeInTheDocument()
  })
})

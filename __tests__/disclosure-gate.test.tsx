import { render, screen, fireEvent } from '@testing-library/react'
import { DisclosureGate } from '@/components/counseling/DisclosureGate'

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))

// react-markdown v10 is ESM-only and Jest's default transformIgnorePatterns
// skips node_modules, so importing it for real wedges the runner. What is
// under test here is the gate -- scroll plus checkbox -- not markdown
// rendering, so a passthrough stub is the honest substitution.
jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children }: { children: string }) => <div>{children}</div>,
}))

const props = {
  counselorId: '',
  counselorName: 'the AI companion',
  providerType: 'AI_COMPANION' as const,
  title: 'Using the AI companion',
  bodyMarkdown: '# Hello\n\nSome text.',
  mode: 'platform' as const,
}

/** Simulates the user reaching the bottom of the scroll region. */
function scrollToEnd() {
  const scroller = screen.getByTestId('disclosure-scroll')
  Object.defineProperty(scroller, 'scrollHeight', { value: 100, configurable: true })
  Object.defineProperty(scroller, 'clientHeight', { value: 100, configurable: true })
  Object.defineProperty(scroller, 'scrollTop', { value: 0, configurable: true })
  fireEvent.scroll(scroller)
}

const acceptButton = () => screen.getByRole('button', { name: /certify|read this/i })

describe('DisclosureGate consent checkbox', () => {
  it('disables the checkbox until the document is read to the end', () => {
    render(<DisclosureGate {...props} />)
    expect(screen.getByRole('checkbox')).toBeDisabled()
  })

  it('keeps the accept button disabled while the box is unchecked', () => {
    render(<DisclosureGate {...props} />)
    expect(acceptButton()).toBeDisabled()
  })

  // The whole point of the gate. A ticked box beside an unread document
  // evidences nothing, and a read document nobody affirmed evidences nothing
  // either. Both, or neither.
  it('requires BOTH scroll and checkbox, not either', () => {
    render(<DisclosureGate {...props} />)

    scrollToEnd()
    const box = screen.getByRole('checkbox')
    expect(box).toBeEnabled()
    expect(acceptButton()).toBeDisabled()

    fireEvent.click(box)
    expect(acceptButton()).toBeEnabled()
  })

  it('re-disables the button if the box is unticked again', () => {
    render(<DisclosureGate {...props} />)
    scrollToEnd()
    const box = screen.getByRole('checkbox')
    fireEvent.click(box)
    expect(acceptButton()).toBeEnabled()
    fireEvent.click(box)
    expect(acceptButton()).toBeDisabled()
  })

  it('carries the certification wording the disclosure requires', () => {
    render(<DisclosureGate {...props} />)
    expect(screen.getByText(/read, understood, and voluntarily accept/i)).toBeInTheDocument()
  })
})

describe('lede by provider type', () => {
  it('names the AI as software, not a person', () => {
    render(<DisclosureGate {...props} />)
    expect(screen.getByText(/automated assistant/i)).toBeInTheDocument()
  })

  it('names a clinical therapist as licensed', () => {
    render(
      <DisclosureGate
        {...props}
        mode="counselor"
        providerType="CLINICAL_THERAPIST"
        counselorName="Dr Reed"
      />
    )
    expect(screen.getByText(/licensed clinical therapist/i)).toBeInTheDocument()
  })

  it('warns that a pastoral coach is not a licensed therapist', () => {
    render(
      <DisclosureGate
        {...props}
        mode="counselor"
        providerType="PASTORAL_COACH"
        counselorName="Pastor Hale"
      />
    )
    expect(screen.getByText(/not a licensed therapist/i)).toBeInTheDocument()
  })
})

import { render, screen, fireEvent, act } from '@testing-library/react'
import { DisclosureGate } from '@/components/counseling/DisclosureGate'

const mockRouterPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockRouterPush }) }))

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

/**
 * What the gate does with a refusal it cannot fix by retrying.
 *
 * The clinical notice gate refuses with NPP_REQUIRED, and before this the only
 * caller of /api/counseling/consent did `if (!res.ok) throw` and rendered the
 * message as red text under role="alert". A member was told to read a notice,
 * given no link to one, and shown the same sentence again every time they
 * pressed the button. The refusal is not an error; it is a destination.
 */
describe('what the gate does with a refusal', () => {
  const clinicalProps = {
    ...props,
    mode: 'counselor' as const,
    providerType: 'CLINICAL_THERAPIST' as const,
    counselorId: 'coun-1',
    counselorName: 'Dr Reed',
  }

  function refuseWith(status: number, payload: unknown) {
    global.fetch = jest.fn(async () => ({
      ok: false,
      status,
      json: async () => payload,
    })) as unknown as typeof fetch
  }

  /** Drives the gate all the way to a submitted acknowledgement. */
  async function acknowledge() {
    scrollToEnd()
    fireEvent.click(screen.getByRole('checkbox'))
    await act(async () => {
      fireEvent.click(acceptButton())
    })
  }

  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('sends a member who has not read the privacy notice to it', async () => {
    refuseWith(403, {
      code: 'NPP_REQUIRED',
      error: 'Before your first session with a licensed therapist, please read how your health information is handled.',
    })
    render(<DisclosureGate {...clinicalProps} />)

    await acknowledge()

    expect(mockRouterPush).toHaveBeenCalledWith(
      expect.stringContaining('/privacy-notice?callbackUrl=')
    )
    // Not an error. Rendering a reading step in red under role="alert" tells
    // the member they did something wrong.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  // The notice returns the member to where they were, and where they were
  // includes the query string. A member on /counseling/consent/x?ref=y who
  // came back to /counseling/consent/x has lost whatever ?ref=y meant, and the
  // round trip is exactly where that is easiest not to notice.
  it('carries the query string, not just the path, through the notice', async () => {
    window.history.pushState({}, '', '/counseling/consent/coun-1?ref=sermon-4')
    refuseWith(403, { code: 'NPP_REQUIRED', error: 'Please read the notice.' })
    render(<DisclosureGate {...clinicalProps} />)

    await acknowledge()

    const destination = mockRouterPush.mock.calls[0][0] as string
    expect(decodeURIComponent(destination)).toContain('/counseling/consent/coun-1?ref=sermon-4')
    window.history.pushState({}, '', '/')
  })

  // The counselor's missing agreement is not the member's to fix and there is
  // no page that would help them, so they stay where they are and read what
  // the server said.
  it('shows the server wording, and does not navigate, when the counselor has no agreement', async () => {
    refuseWith(409, {
      code: 'BAA_REQUIRED',
      error: 'This therapist is not able to take new sessions just yet.',
    })
    render(<DisclosureGate {...clinicalProps} />)

    await acknowledge()

    expect(mockRouterPush).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(/not able to take new sessions/i)
  })

  it('still reports an ordinary failure as an error', async () => {
    refuseWith(500, { error: 'We could not start this engagement.' })
    render(<DisclosureGate {...clinicalProps} />)

    await acknowledge()

    expect(mockRouterPush).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(/could not start this engagement/i)
  })
})

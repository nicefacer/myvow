import { render, screen, fireEvent, act } from '@testing-library/react'
import { BaaSigningForm } from '@/components/counseling/BaaSigningForm'

/**
 * The counselor's click-through signature on the Business Associate
 * Agreement.
 *
 * Two things are under test, and both are about what the recorded signature
 * evidences. The first is the same reading friction DisclosureGate applies to
 * the engagement disclosure -- a ticked box beside an unread document
 * evidences nothing, and this document binds the signer for six years. The
 * second is the date: an ALREADY_SIGNED reply carries no signedAt, and the
 * form must not fill that gap with a date of its own.
 */

// react-markdown v10 is ESM-only and Jest's default transformIgnorePatterns
// skips node_modules, so importing it for real wedges the runner. The gate is
// what is under test, not markdown rendering.
jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children }: { children: string }) => <div>{children}</div>,
}))

const props = {
  title: 'Business Associate Agreement',
  bodyMarkdown: '# BAA\n\nTerms.',
  version: 1,
  counselorName: 'Dr Reed',
}

/** Simulates the counselor reaching the bottom of the agreement. */
function scrollToEnd() {
  const scroller = screen.getByTestId('agreement-body')
  Object.defineProperty(scroller, 'scrollHeight', { value: 100, configurable: true })
  Object.defineProperty(scroller, 'clientHeight', { value: 100, configurable: true })
  Object.defineProperty(scroller, 'scrollTop', { value: 0, configurable: true })
  fireEvent.scroll(scroller)
}

const signButton = () => screen.getByRole('button', { name: /sign this agreement|recording/i })

/** Everything the route validates, so only the reading gate is left in play. */
function fillSignerDetails() {
  fireEvent.change(screen.getByLabelText(/full legal name/i), {
    target: { value: 'Dr Alex Reed' },
  })
  fireEvent.change(screen.getByLabelText(/your title/i), {
    target: { value: 'Licensed Clinical Social Worker' },
  })
  fireEvent.change(screen.getByLabelText(/email address/i), {
    target: { value: 'reed@clinic.invalid' },
  })
}

function replyWith(status: number, payload: unknown) {
  global.fetch = jest.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  })) as unknown as typeof fetch
}

beforeEach(() => {
  jest.clearAllMocks()
})

describe('reading the agreement before signing it', () => {
  it('disables the acceptance box until the agreement is read to the end', () => {
    render(<BaaSigningForm {...props} />)
    expect(screen.getByRole('checkbox')).toBeDisabled()
    expect(screen.getByText(/read to the end/i)).toBeInTheDocument()
  })

  it('keeps the sign button disabled on a document nobody scrolled', () => {
    render(<BaaSigningForm {...props} />)
    fillSignerDetails()
    expect(signButton()).toBeDisabled()
  })

  // Both, or neither: a read document nobody affirmed evidences nothing, and
  // an affirmation on an unread document evidences nothing either.
  it('requires the scroll and the box, not either', () => {
    render(<BaaSigningForm {...props} />)
    fillSignerDetails()

    scrollToEnd()
    const box = screen.getByRole('checkbox')
    expect(box).toBeEnabled()
    expect(signButton()).toBeDisabled()

    fireEvent.click(box)
    expect(signButton()).toBeEnabled()
  })

  it('still requires the signer details once the agreement is read', () => {
    render(<BaaSigningForm {...props} />)
    scrollToEnd()
    fireEvent.click(screen.getByRole('checkbox'))
    // Name is prefilled; title and email are not.
    expect(signButton()).toBeDisabled()
  })

  // `required` on this box was inert -- no <form> around it, and the button is
  // type="button" -- so it described a gate that did not exist. The gate is
  // `disabled`, which the tests above exercise.
  it('does not claim a validation gate it does not have', () => {
    render(<BaaSigningForm {...props} />)
    expect(screen.getByRole('checkbox')).not.toBeRequired()
  })
})

describe('what the form does with the reply', () => {
  /** Drives the form all the way to a submitted signature. */
  async function sign() {
    fillSignerDetails()
    scrollToEnd()
    fireEvent.click(screen.getByRole('checkbox'))
    await act(async () => {
      fireEvent.click(signButton())
    })
  }

  it('confirms a recorded signature and shows the date the server recorded', async () => {
    replyWith(200, { signedAt: '2026-01-05T10:00:00.000Z' })
    render(<BaaSigningForm {...props} />)

    await sign()

    expect(screen.getByText(/version 1 of this agreement is on file/i)).toBeInTheDocument()
    expect(screen.getByText(/signed on/i)).toBeInTheDocument()
  })

  // A second submit against the agreement in force is not a failure: the
  // signature is on file. But the 409 carries no signedAt, and the form used
  // to store `new Date()` in its place -- a fabricated legal date, sitting in
  // state next to real ones, on the most binding document on the platform.
  it('confirms an already-recorded signature without inventing a date', async () => {
    replyWith(409, { code: 'ALREADY_SIGNED', error: 'You have already signed.' })
    render(<BaaSigningForm {...props} />)

    await sign()

    expect(screen.getByText(/version 1 of this agreement is on file/i)).toBeInTheDocument()
    expect(screen.queryByText(/signed on/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('reports a genuine refusal as an error and stays on the form', async () => {
    replyWith(500, { code: 'AGREEMENT_UNAVAILABLE', error: 'We could not record that signature.' })
    render(<BaaSigningForm {...props} />)

    await sign()

    expect(screen.getByRole('alert')).toHaveTextContent(/could not record that signature/i)
    expect(screen.queryByText(/is on file for you/i)).not.toBeInTheDocument()
  })
})

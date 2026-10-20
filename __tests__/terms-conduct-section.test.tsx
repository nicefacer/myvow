import { render, screen } from '@testing-library/react'
import TermsPage from '@/app/(main)/terms/page'

/**
 * The refund policy page tells a reader that "the full list is in our Terms &
 * Conditions", so the terms have to carry it: a published cross-reference to a
 * section that does not exist is a worse promise than no promise.
 *
 * It also has to carry the boundary from amendment M3, in both directions --
 * conduct can cost you your place here, and it never changes who gets the
 * money -- because that boundary is the thing that stops an abuse accusation
 * becoming a bargaining chip in every dispute.
 */
describe('the conduct section of the terms', () => {
  beforeEach(() => {
    render(<TermsPage />)
  })

  it('lists the conduct the owner named as offences', () => {
    for (const phrase of [/bullying/i, /stalking/i, /name-calling/i, /provoking or inciting/i, /antisemitic/i, /false accusations/i]) {
      expect(screen.getAllByText(phrase).length).toBeGreaterThan(0)
    }
  })

  it('says a human decides the consequence, and names the three', () => {
    expect(screen.getAllByText(/a warning, restrict what you can do, or remove you/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/A human being decides it, every time/i).length).toBeGreaterThan(0)
  })

  it('says conduct never changes who gets the money, and why', () => {
    expect(screen.getAllByText(/never does is change who gets the money/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/bargaining chip/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/decided on the evidence of the work/i).length).toBeGreaterThan(0)
  })

  it('rules out an automatic money penalty for conduct', () => {
    expect(screen.getAllByText(/No system here forfeits anyone/i).length).toBeGreaterThan(0)
  })
})

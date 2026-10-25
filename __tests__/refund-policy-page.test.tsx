import { render, screen } from '@testing-library/react'
import RefundPolicyPage from '@/app/(main)/refund/page'
import { refundBandCeilingBps, refundBandFloorBps } from '@/lib/money/refund-band'
import { digitalRefundHours } from '@/lib/money/refund-policy'
import { describeRefundTiming } from '@/lib/money/refund-window'

/**
 * The published policy and the code that enforces it must say the same thing.
 *
 * This renders the page and checks that each figure on it came from the
 * accessor that decides it, rather than from a number somebody typed into the
 * prose. A policy page promising a percentage the system will not settle at is
 * worse than no page: it is a promise MyVow cannot keep, and the kind of thing
 * that produces the chargebacks this whole programme exists to avoid.
 */
describe('the refund policy page', () => {
  beforeEach(() => {
    render(<RefundPolicyPage />)
  })

  it('prints the refund band from the band itself, both ways round', () => {
    const floor = refundBandFloorBps() / 100
    const ceiling = refundBandCeilingBps() / 100
    expect(screen.getAllByText(new RegExp(`${floor}% to ${ceiling}%`)).length).toBeGreaterThan(0)
    // And what the seller keeps, which is the same figure read from the other
    // side: a page that gives only one of them reads as a different deal to
    // each party.
    expect(
      screen.getAllByText(new RegExp(`${100 - ceiling}%`)).length
    ).toBeGreaterThan(0)
  })

  it('prints the weekly cycle the money code keeps', () => {
    const timing = describeRefundTiming()
    expect(screen.getAllByText(new RegExp(timing.worked)).length).toBeGreaterThan(0)
    expect(screen.getAllByText(new RegExp(timing.cutoff)).length).toBeGreaterThan(0)
    expect(screen.getAllByText(new RegExp(`\\b${timing.sent}\\b`)).length).toBeGreaterThan(0)
  })

  it('prints the digital window from the accessor that enforces it', () => {
    expect(screen.getAllByText(new RegExp(`${digitalRefundHours()} hours`)).length).toBeGreaterThan(0)
  })

  it('says a full refund returns the price and not the transaction fee', () => {
    expect(screen.getAllByText(/not the transaction fee/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/you receive \$35/i).length).toBeGreaterThan(0)
  })

  it('carries an effective date, because superseding a published promise needs one', () => {
    expect(screen.getAllByText(/take effect on/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/governed by the policy published when you made it/i).length).toBeGreaterThan(0)
  })

  it('says conduct never moves money, which is the point of keeping them apart', () => {
    expect(screen.getAllByText(/What conduct never does is change a refund/i).length).toBeGreaterThan(0)
  })

  it('sends the buyer to the seller first, with admin as the escalation', () => {
    expect(screen.getAllByText(/You settle it with the seller first/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/If you cannot agree/i).length).toBeGreaterThan(0)
  })

  it('tells a buyer that a chargeback is recovered from the seller in full', () => {
    expect(screen.getAllByText(/recovered in full from the seller/i).length).toBeGreaterThan(0)
  })

  it('names add-ons as the remedy for scope that grew', () => {
    expect(screen.getAllByText(/buy an add-on/i).length).toBeGreaterThan(0)
  })

  it('no longer promises the 14-day cooling-off period it superseded', () => {
    // Section 1 may mention the superseded promise by name; what must be gone
    // is the old section that offered it.
    expect(screen.queryByText(/The 14-day cooling-off period/)).toBeNull()
  })
})

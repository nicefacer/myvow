import { canTransition, sourcesFor, isTerminal } from '@/lib/money/payout-state'

describe('payout state table', () => {
  it('allows only the documented edges', () => {
    expect(canTransition('REQUESTED', 'VERIFIED', 'SYSTEM')).toBe(true)
    expect(canTransition('VERIFIED', 'AUTHORISED', 'ADMIN')).toBe(true)
    expect(canTransition('AUTHORISED', 'PAID', 'SYSTEM')).toBe(true)
  })

  it('refuses an authorisation that skips verification', () => {
    expect(canTransition('REQUESTED', 'AUTHORISED', 'ADMIN')).toBe(false)
  })

  it('never lets a seller authorise or pay', () => {
    expect(canTransition('VERIFIED', 'AUTHORISED', 'SELLER')).toBe(false)
    expect(canTransition('AUTHORISED', 'PAID', 'SELLER')).toBe(false)
  })

  it('names every source state for a move, for an updateMany WHERE', () => {
    expect(sourcesFor('REJECTED', 'ADMIN').sort()).toEqual(['AUTHORISED', 'REQUESTED', 'VERIFIED'])
  })

  /**
   * An authorised payout that the Friday run keeps skipping (the seller's
   * balance went negative on a refund) has to have a way back, or the money is
   * debited, unpayable and unreturnable for ever. friday-run.ts says in so many
   * words that a person can reject it; this is the edge that lets them.
   */
  it('lets an administrator reject an authorised payout the Friday run cannot pay', () => {
    expect(canTransition('AUTHORISED', 'REJECTED', 'ADMIN')).toBe(true)
    expect(canTransition('AUTHORISED', 'REJECTED', 'SYSTEM')).toBe(false)
    expect(canTransition('AUTHORISED', 'REJECTED', 'SELLER')).toBe(false)
  })

  it('keeps the moves the Friday run makes to the system alone', () => {
    expect(sourcesFor('PAID', 'SYSTEM')).toEqual(['AUTHORISED'])
    expect(sourcesFor('FAILED', 'SYSTEM')).toEqual(['AUTHORISED'])
  })

  it('treats PAID, FAILED and REJECTED as terminal', () => {
    for (const s of ['PAID', 'FAILED', 'REJECTED'] as const) expect(isTerminal(s)).toBe(true)
  })
})

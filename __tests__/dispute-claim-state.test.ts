import {
  CLAIM_STATUSES,
  canTransition,
  isOpen,
  isTerminal,
  sourcesFor,
  type ClaimActor,
  type ClaimStatus,
} from '@/lib/disputes/claim-state'

/**
 * The dispute flow (plan task B1; decision D10, amendments M4 and M6): the
 * buyer claims, the seller answers with a counter-offer, the buyer accepts or
 * rejects, and a named human decides only when they cannot agree.
 *
 * The evenness test from M4 is what these cases are really about: no edge may
 * give either side a structural advantage, and silence must never award the
 * money.
 */
describe('the claim state table', () => {
  it('lets the seller answer: accept outright, or counter', () => {
    expect(canTransition('AWAITING_COUNSELOR', 'RESOLVED', 'SELLER')).toBe(true)
    expect(canTransition('AWAITING_COUNSELOR', 'AWAITING_CLIENT', 'SELLER')).toBe(true)
  })

  it('lets the buyer accept the counter-offer, with nobody else involved', () => {
    expect(canTransition('AWAITING_CLIENT', 'RESOLVED', 'BUYER')).toBe(true)
  })

  it('lets the buyer reject it, which escalates to a human', () => {
    expect(canTransition('AWAITING_CLIENT', 'AWAITING_REVIEW', 'BUYER')).toBe(true)
  })

  /**
   * The most important rule in the whole plan. A missed deadline sends the
   * claim to a person; it never hands the money to the other side. A
   * default-win on silence is how a buyer gets free work, and a default-loss
   * is how a seller is robbed by a buyer who files and goes quiet.
   */
  it('escalates on silence from either side, and awards nothing', () => {
    expect(canTransition('AWAITING_COUNSELOR', 'AWAITING_REVIEW', 'SYSTEM')).toBe(true)
    expect(canTransition('AWAITING_CLIENT', 'AWAITING_REVIEW', 'SYSTEM')).toBe(true)
    // The system can never resolve a claim: resolving moves money.
    expect(canTransition('AWAITING_COUNSELOR', 'RESOLVED', 'SYSTEM')).toBe(false)
    expect(canTransition('AWAITING_CLIENT', 'RESOLVED', 'SYSTEM')).toBe(false)
    expect(canTransition('AWAITING_REVIEW', 'RESOLVED', 'SYSTEM')).toBe(false)
  })

  it('lets a named administrator decide an escalation, and only an escalation', () => {
    expect(canTransition('AWAITING_REVIEW', 'RESOLVED', 'ADMIN')).toBe(true)
    // Not while the two parties still have it: admin is the escalation, not
    // the entry point (amendment M6).
    expect(canTransition('AWAITING_COUNSELOR', 'RESOLVED', 'ADMIN')).toBe(false)
    expect(canTransition('AWAITING_CLIENT', 'RESOLVED', 'ADMIN')).toBe(false)
  })

  it('lets the buyer withdraw from any open state', () => {
    for (const from of ['AWAITING_COUNSELOR', 'AWAITING_CLIENT', 'AWAITING_REVIEW'] as ClaimStatus[]) {
      expect(canTransition(from, 'WITHDRAWN', 'BUYER')).toBe(true)
    }
  })

  it('never lets a seller withdraw the buyer claim, or resolve an escalation', () => {
    for (const from of CLAIM_STATUSES) {
      expect(canTransition(from, 'WITHDRAWN', 'SELLER')).toBe(false)
    }
    expect(canTransition('AWAITING_REVIEW', 'RESOLVED', 'SELLER')).toBe(false)
  })

  it('never lets the buyer resolve their own claim at their own figure', () => {
    // A buyer accepting a counter-offer is AWAITING_CLIENT -> RESOLVED, which
    // is above. From AWAITING_COUNSELOR there is nothing for them to accept:
    // the seller has not answered.
    expect(canTransition('AWAITING_COUNSELOR', 'RESOLVED', 'BUYER')).toBe(false)
  })

  it('never reopens a claim that has ended', () => {
    for (const from of ['RESOLVED', 'WITHDRAWN'] as ClaimStatus[]) {
      for (const to of CLAIM_STATUSES) {
        for (const by of ['BUYER', 'SELLER', 'ADMIN', 'SYSTEM'] as ClaimActor[]) {
          expect(canTransition(from, to, by)).toBe(false)
        }
      }
      expect(isTerminal(from)).toBe(true)
    }
  })

  it('names every source state for a move, for an updateMany WHERE', () => {
    expect(sourcesFor('AWAITING_REVIEW', 'SYSTEM').sort()).toEqual(['AWAITING_CLIENT', 'AWAITING_COUNSELOR'])
    expect(sourcesFor('RESOLVED', 'ADMIN')).toEqual(['AWAITING_REVIEW'])
    expect(sourcesFor('RESOLVED', 'SELLER')).toEqual(['AWAITING_COUNSELOR'])
    expect(sourcesFor('RESOLVED', 'BUYER')).toEqual(['AWAITING_CLIENT'])
  })

  /**
   * isOpen is what holds the money frozen and what keeps a won chargeback from
   * unfreezing an escrow underneath a live claim, so AWAITING_CLIENT has to be
   * in it. A claim waiting on the buyer is every bit as open as one waiting on
   * the seller.
   */
  it('counts all three waiting states as open', () => {
    expect(isOpen('AWAITING_COUNSELOR')).toBe(true)
    expect(isOpen('AWAITING_CLIENT')).toBe(true)
    expect(isOpen('AWAITING_REVIEW')).toBe(true)
    expect(isOpen('RESOLVED')).toBe(false)
    expect(isOpen('WITHDRAWN')).toBe(false)
  })

  it('covers every status, so a new one cannot be forgotten', () => {
    expect(CLAIM_STATUSES).toHaveLength(5)
    for (const status of CLAIM_STATUSES) expect(() => isTerminal(status)).not.toThrow()
  })
})

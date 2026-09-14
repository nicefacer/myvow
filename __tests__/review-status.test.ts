import {
  canTransition,
  assertTransition,
  InvalidReviewTransitionError,
} from '@/lib/reviews/status'

/**
 * The transitions are the queue's whole contract. A reviewer who can move a
 * completed case back to pending can un-answer someone; a case that can go
 * straight from pending to completed was never read by anyone.
 */
describe('canTransition', () => {
  it('lets a pending case be claimed or cancelled', () => {
    expect(canTransition('PENDING', 'CLAIMED')).toBe(true)
    expect(canTransition('PENDING', 'CANCELLED')).toBe(true)
  })

  it('lets a claimed case be completed, or released back to the queue', () => {
    expect(canTransition('CLAIMED', 'COMPLETED')).toBe(true)
    expect(canTransition('CLAIMED', 'PENDING')).toBe(true)
  })

  // Completing without claiming means nobody was ever accountable for reading it.
  it('refuses to complete a case nobody claimed', () => {
    expect(canTransition('PENDING', 'COMPLETED')).toBe(false)
  })

  it('refuses to reopen a finished case', () => {
    for (const to of ['PENDING', 'CLAIMED', 'CANCELLED'] as const) {
      expect(canTransition('COMPLETED', to)).toBe(false)
      expect(canTransition('CANCELLED', to)).toBe(false)
    }
  })

  it('refuses a transition to the state it is already in', () => {
    for (const s of ['PENDING', 'CLAIMED', 'COMPLETED', 'CANCELLED'] as const) {
      expect(canTransition(s, s)).toBe(false)
    }
  })
})

describe('assertTransition', () => {
  it('names both states, so a log line is enough to debug from', () => {
    expect(() => assertTransition('COMPLETED', 'PENDING')).toThrow(/COMPLETED.*PENDING/)
    expect(() => assertTransition('COMPLETED', 'PENDING')).toThrow(InvalidReviewTransitionError)
  })

  it('is silent on a permitted transition', () => {
    expect(() => assertTransition('PENDING', 'CLAIMED')).not.toThrow()
  })
})

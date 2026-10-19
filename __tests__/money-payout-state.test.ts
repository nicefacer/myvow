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
    expect(sourcesFor('REJECTED', 'ADMIN').sort()).toEqual(['REQUESTED', 'VERIFIED'])
  })

  it('treats PAID, FAILED and REJECTED as terminal', () => {
    for (const s of ['PAID', 'FAILED', 'REJECTED'] as const) expect(isTerminal(s)).toBe(true)
  })
})

import { canTransition, type EscrowStatusName } from '@/lib/escrow/state'

/**
 * C2b was split out of C2a on the promise that packages and retainers would
 * need no change to the escrow state machine. This is that promise, written
 * down. If it fails, the design has drifted and the reason for the split is
 * gone.
 */
describe('escrow state machine boundary', () => {
  const EXPECTED: EscrowStatusName[] = [
    'PENDING_PAYMENT',
    'HELD',
    'DISPUTED',
    'RELEASED',
    'PARTIALLY_REFUNDED',
    'REFUNDED',
    'CHARGED_BACK',
  ]

  const EXPECTED_EDGES: [EscrowStatusName, EscrowStatusName][] = [
    ['PENDING_PAYMENT', 'HELD'],
    ['HELD', 'RELEASED'],
    ['HELD', 'DISPUTED'],
    ['HELD', 'REFUNDED'],
    ['DISPUTED', 'RELEASED'],
    ['DISPUTED', 'PARTIALLY_REFUNDED'],
    ['DISPUTED', 'REFUNDED'],
    ['RELEASED', 'CHARGED_BACK'],
    ['PARTIALLY_REFUNDED', 'CHARGED_BACK'],
  ]

  it('REGRESSION: the legal edge set is exactly what C1 shipped', () => {
    for (const from of EXPECTED) {
      for (const to of EXPECTED) {
        const expected = EXPECTED_EDGES.some(([f, t]) => f === from && t === to)
        expect(canTransition(from, to)).toBe(expected)
      }
    }
  })

  it('REGRESSION: no PARTIALLY_RELEASED state was introduced', () => {
    expect(canTransition('HELD', 'PARTIALLY_RELEASED' as EscrowStatusName)).toBe(false)
  })
})

import {
  assertTransition,
  canTransition,
  shouldAutoRelease,
  type EscrowStatusName,
  type ReleaseCandidate,
} from '@/lib/escrow/state'

const ALL: EscrowStatusName[] = [
  'PENDING_PAYMENT',
  'HELD',
  'DISPUTED',
  'RELEASED',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
  'CHARGED_BACK',
]

const LEGAL: [EscrowStatusName, EscrowStatusName][] = [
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

describe('transitions', () => {
  it.each(LEGAL)('permits %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true)
    expect(() => assertTransition(from, to)).not.toThrow()
  })

  // Table-driven on purpose: adding a status without deciding its edges makes
  // this fail, which is the point.
  it('rejects every edge not on the legal list', () => {
    for (const from of ALL) {
      for (const to of ALL) {
        const legal = LEGAL.some(([f, t]) => f === from && t === to)
        if (legal) continue
        expect(canTransition(from, to)).toBe(false)
        expect(() => assertTransition(from, to)).toThrow()
      }
    }
  })

  it('refuses to refund a released escrow', () => {
    expect(canTransition('RELEASED', 'REFUNDED')).toBe(false)
  })

  it('refuses to dispute a released escrow', () => {
    expect(canTransition('RELEASED', 'DISPUTED')).toBe(false)
  })
})

describe('shouldAutoRelease', () => {
  const now = new Date('2026-09-01T12:00:00Z')
  const past = new Date('2026-09-01T11:00:00Z')
  const future = new Date('2026-09-01T13:00:00Z')

  const base: ReleaseCandidate = {
    status: 'HELD',
    counselorCompletedAt: null,
    clientCompletedAt: null,
    autoReleaseAt: null,
  }

  it('releases when both parties have completed', () => {
    expect(
      shouldAutoRelease(
        { ...base, counselorCompletedAt: past, clientCompletedAt: past, autoReleaseAt: future },
        now
      )
    ).toBe(true)
  })

  it('releases when the counselor completed and the window has elapsed', () => {
    expect(
      shouldAutoRelease({ ...base, counselorCompletedAt: past, autoReleaseAt: past }, now)
    ).toBe(true)
  })

  it('does NOT release on the client alone', () => {
    expect(shouldAutoRelease({ ...base, clientCompletedAt: past }, now)).toBe(false)
  })

  it('does NOT release before the window elapses', () => {
    expect(
      shouldAutoRelease({ ...base, counselorCompletedAt: past, autoReleaseAt: future }, now)
    ).toBe(false)
  })

  // A claim filed at hour 71 must not be overtaken by the window.
  it('does NOT release while disputed, even past the window', () => {
    expect(
      shouldAutoRelease(
        {
          status: 'DISPUTED',
          counselorCompletedAt: past,
          clientCompletedAt: past,
          autoReleaseAt: past,
        },
        now
      )
    ).toBe(false)
  })

  it('does NOT release an escrow that is not held', () => {
    for (const status of ['PENDING_PAYMENT', 'RELEASED', 'REFUNDED'] as EscrowStatusName[]) {
      expect(
        shouldAutoRelease(
          { status, counselorCompletedAt: past, clientCompletedAt: past, autoReleaseAt: past },
          now
        )
      ).toBe(false)
    }
  })
})

import {
  COMMISSION_BPS,
  commissionFor,
  reverseCommission,
  earnsCommission,
  withinRecruitmentWindow,
  RECRUITMENT_WINDOW_MONTHS,
  type CommissionableLane,
} from '@/lib/affiliate/commission'

describe('commissionFor', () => {
  it('takes 5%', () => {
    expect(COMMISSION_BPS).toBe(500)
    expect(commissionFor(10_000)).toBe(500)
    expect(commissionFor(2_900)).toBe(145)
  })

  // The platform can absorb a remainder; an affiliate paid a rounded-up cent
  // on every commission is money the platform never took.
  it('REGRESSION: rounds down, so the platform never pays out more than it took', () => {
    expect(commissionFor(199)).toBe(9) // 9.95 -> 9
    expect(commissionFor(1)).toBe(0)
    expect(commissionFor(19)).toBe(0)
  })

  it('never exceeds the base', () => {
    for (const base of [0, 1, 7, 99, 100_000]) {
      expect(commissionFor(base)).toBeLessThanOrEqual(base)
    }
  })

  it('refuses a negative or non-integer base', () => {
    expect(() => commissionFor(-1)).toThrow()
    expect(() => commissionFor(10.5)).toThrow()
  })

  it('is zero for a zero base', () => {
    expect(commissionFor(0)).toBe(0)
  })
})

describe('earnsCommission', () => {
  // THE constraint. Paying for a counseling client referral is a felony in
  // Florida and prohibited fee-splitting in California and New York, and it
  // costs the counselor their licence under ACA C.6.d. It must be impossible,
  // not merely undocumented.
  it('REGRESSION: never pays on a clinical engagement', () => {
    expect(earnsCommission('CLINICAL_SESSION' as CommissionableLane)).toBe(false)
  })

  it('REGRESSION: never pays on a pastoral engagement', () => {
    expect(earnsCommission('PASTORAL_SESSION' as CommissionableLane)).toBe(false)
  })

  it('pays on a chat assistant subscription', () => {
    expect(earnsCommission('CHAT_SUBSCRIPTION')).toBe(true)
  })

  it('pays on counselor recruitment', () => {
    expect(earnsCommission('COUNSELOR_RECRUITMENT')).toBe(true)
  })

  it('refuses anything it has never heard of, rather than defaulting to pay', () => {
    expect(earnsCommission('SOMETHING_NEW' as CommissionableLane)).toBe(false)
  })
})

describe('reverseCommission', () => {
  it('reverses the whole commission on a full refund', () => {
    // 5% of 10000 is 500; refunding all of it reverses all of it.
    expect(reverseCommission({ commissionCents: 500, baseCents: 10_000, refundedCents: 10_000 })).toBe(
      500
    )
  })

  it('reverses proportionally on a partial refund', () => {
    expect(reverseCommission({ commissionCents: 500, baseCents: 10_000, refundedCents: 5_000 })).toBe(
      250
    )
  })

  // Rounds UP here, the opposite of accrual: on the way back the platform
  // recovers the full cent rather than leaving a fraction with the affiliate.
  it('REGRESSION: rounds a partial reversal up, mirroring the round-down on accrual', () => {
    expect(reverseCommission({ commissionCents: 500, baseCents: 10_000, refundedCents: 3_333 })).toBe(
      167
    )
  })

  it('never reverses more than was earned', () => {
    expect(
      reverseCommission({ commissionCents: 500, baseCents: 10_000, refundedCents: 99_999 })
    ).toBe(500)
  })

  it('reverses nothing when nothing was refunded', () => {
    expect(reverseCommission({ commissionCents: 500, baseCents: 10_000, refundedCents: 0 })).toBe(0)
  })
})

describe('withinRecruitmentWindow', () => {
  const approved = new Date('2026-01-15T00:00:00Z')

  it('earns inside the window', () => {
    expect(withinRecruitmentWindow(approved, new Date('2026-06-15T00:00:00Z'))).toBe(true)
  })

  it('stops at the boundary', () => {
    const past = new Date(approved)
    past.setUTCMonth(past.getUTCMonth() + RECRUITMENT_WINDOW_MONTHS)
    expect(withinRecruitmentWindow(approved, past)).toBe(false)
  })

  it('does not earn before approval', () => {
    expect(withinRecruitmentWindow(approved, new Date('2025-12-01T00:00:00Z'))).toBe(false)
  })

  it('is bounded, not perpetual', () => {
    expect(RECRUITMENT_WINDOW_MONTHS).toBeGreaterThan(0)
    expect(RECRUITMENT_WINDOW_MONTHS).toBeLessThanOrEqual(24)
  })
})

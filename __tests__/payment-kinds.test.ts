import {
  PAYMENT_KINDS,
  kindFromMetadataType,
  specFor,
  STATEMENT_PREFIX_BUDGET,
  type PaymentKind,
} from '@/lib/escrow/payment-kinds'

const ALL = Object.keys(PAYMENT_KINDS) as PaymentKind[]

describe('PAYMENT_KINDS', () => {
  it('gives every kind a complete spec', () => {
    for (const kind of ALL) {
      const spec = specFor(kind)
      expect(spec.metadataType.length).toBeGreaterThan(0)
      expect(spec.label.length).toBeGreaterThan(0)
      expect(spec.statementSuffix.length).toBeGreaterThan(0)
    }
  })

  it('classifies every kind as platform or counselor money', () => {
    // The invariant that answers "does this payment belong to the coach or to
    // the company". Adding a kind without deciding fails here.
    for (const kind of ALL) {
      expect(['PLATFORM', 'COUNSELOR']).toContain(specFor(kind).settlement)
    }
  })

  it('routes exactly the counseling kinds and coach-course and coach-product sales to the counselor', () => {
    // coach_course (Slice 11) is a coach's own product: their money less the
    // platform take and processor fee, credited to the coach's wallet when the sale settles.
    const counselorKinds = ALL.filter((k) => specFor(k).settlement === 'COUNSELOR').sort()
    expect(counselorKinds).toEqual([
      'coach_course',
      'coach_product',
      'counseling_package',
      'counseling_retainer',
      'counseling_session',
    ])
  })

  it('keeps training and courses as platform money', () => {
    expect(specFor('provider_training').settlement).toBe('PLATFORM')
    expect(specFor('course_enrollment').settlement).toBe('PLATFORM')
    expect(specFor('shop_order').settlement).toBe('PLATFORM')
  })

  it('gives every kind a unique metadata type', () => {
    // A collision would route two kinds down one webhook branch.
    const types = ALL.map((k) => specFor(k).metadataType)
    expect(new Set(types).size).toBe(types.length)
  })

  it('separates training from counseling retainers', () => {
    // The live defect: both subscriptions shipped as 'counseling_retainer'.
    expect(specFor('provider_training').metadataType).toBe('provider_training')
    expect(specFor('counseling_retainer').metadataType).toBe('counseling_retainer')
  })

  it('preserves the metadata strings already in flight', () => {
    expect(specFor('counseling_session').metadataType).toBe('counseling_escrow')
    expect(specFor('counseling_package').metadataType).toBe('counseling_package')
    expect(specFor('course_enrollment').metadataType).toBe('course_enrollment')
    expect(specFor('shop_order').metadataType).toBe('shop')
  })

  it('classifies the church subscription as platform revenue', () => {
    expect(specFor('church_subscription').settlement).toBe('PLATFORM')
    expect(specFor('church_subscription').metadataType).toBe('church_subscription')
  })

  it('classifies the AI subscription as platform revenue', () => {
    expect(specFor('ai_subscription').settlement).toBe('PLATFORM')
    expect(specFor('ai_subscription').metadataType).toBe('ai_subscription')
  })
})

describe('statement suffixes', () => {
  it('uses only characters Stripe accepts', () => {
    for (const kind of ALL) {
      expect(specFor(kind).statementSuffix).toMatch(/^[A-Za-z0-9 ]+$/)
    }
  })

  it('leaves room for the account prefix inside the 22-character cap', () => {
    for (const kind of ALL) {
      expect(specFor(kind).statementSuffix.length).toBeLessThanOrEqual(
        22 - STATEMENT_PREFIX_BUDGET
      )
    }
  })
})

describe('labels', () => {
  it('never carries counselor-authored text', () => {
    // Labels are constants. No per-purchase value is interpolated, so no
    // service title, quote title or session count can reach Stripe.
    for (const kind of ALL) {
      expect(specFor(kind).label).toMatch(/^MyVow [a-z]+$/)
    }
  })
})

describe('kindFromMetadataType', () => {
  it('round-trips every kind', () => {
    for (const kind of ALL) {
      expect(kindFromMetadataType(specFor(kind).metadataType)).toBe(kind)
    }
  })

  it('returns null for anything unrecognised', () => {
    expect(kindFromMetadataType('counseling_esrow')).toBeNull()
    expect(kindFromMetadataType('')).toBeNull()
    expect(kindFromMetadataType(undefined)).toBeNull()
    expect(kindFromMetadataType(null)).toBeNull()
  })
})

import { hashTerms, buildRetainerTerms, validateAutoRenewalConsent } from '@/lib/pricing/rosca'

const terms = buildRetainerTerms({
  counselorName: 'Grace Adeyemi',
  monthlyPriceCents: 24000,
  currency: 'USD',
})

describe('buildRetainerTerms', () => {
  // FTC ROSCA requires the material terms to be disclosed clearly before
  // billing information is collected. Each of these is one of them.
  it('states the price', () => {
    expect(terms).toContain('240.00')
  })

  it('states that it renews automatically', () => {
    expect(terms.toLowerCase()).toContain('automatically')
  })

  it('states the billing frequency', () => {
    expect(terms.toLowerCase()).toContain('every month')
  })

  it('says how to cancel', () => {
    expect(terms.toLowerCase()).toContain('cancel')
  })

  it('says when cancellation takes effect', () => {
    expect(terms.toLowerCase()).toContain('end of the')
  })

  it('names the counselor', () => {
    expect(terms).toContain('Grace Adeyemi')
  })

  it('says there is no minimum term', () => {
    expect(terms.toLowerCase()).toContain('no minimum term')
  })
})

describe('hashTerms', () => {
  it('is stable', () => {
    expect(hashTerms(terms)).toBe(hashTerms(terms))
  })

  it('produces a 64-character hex digest', () => {
    expect(hashTerms(terms)).toMatch(/^[0-9a-f]{64}$/)
  })

  it('changes when a single character changes', () => {
    expect(hashTerms(terms)).not.toBe(hashTerms(terms + ' '))
  })
})

describe('validateAutoRenewalConsent', () => {
  it('accepts a matching, acknowledged snapshot', () => {
    expect(
      validateAutoRenewalConsent({ termsText: terms, termsHash: hashTerms(terms), acknowledged: true })
    ).toEqual({ status: 'OK' })
  })

  // Without the evidence there is no defensible consent, so the subscription
  // must not be creatable.
  it('rejects an empty snapshot', () => {
    expect(
      validateAutoRenewalConsent({ termsText: '', termsHash: hashTerms(''), acknowledged: true })
    ).toEqual({ status: 'REJECTED', reason: 'NO_TERMS_SNAPSHOT' })
  })

  it('rejects a snapshot whose hash does not match', () => {
    expect(
      validateAutoRenewalConsent({ termsText: terms, termsHash: 'deadbeef', acknowledged: true })
    ).toEqual({ status: 'REJECTED', reason: 'HASH_MISMATCH' })
  })

  it('rejects an unacknowledged subscription', () => {
    expect(
      validateAutoRenewalConsent({
        termsText: terms,
        termsHash: hashTerms(terms),
        acknowledged: false,
      })
    ).toEqual({ status: 'REJECTED', reason: 'NOT_ACKNOWLEDGED' })
  })
})

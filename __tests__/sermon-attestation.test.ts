import {
  buildSermonAttestationTerms,
  validateSermonAttestation,
  SERMON_TERMS_VERSION,
} from '@/lib/sermons/attestation'
import { hashTerms } from '@/lib/pricing/rosca'

function validate(overrides: Partial<{ acknowledged: boolean; termsHash: string }> = {}) {
  const termsText = buildSermonAttestationTerms({ churchName: 'Grace Chapel' })
  return validateSermonAttestation({
    termsText,
    termsHash: overrides.termsHash ?? hashTerms(termsText),
    acknowledged: overrides.acknowledged ?? true,
  })
}

describe('buildSermonAttestationTerms', () => {
  it('names the church, so the record is about a specific party', () => {
    expect(buildSermonAttestationTerms({ churchName: 'Grace Chapel' })).toContain('Grace Chapel')
  })

  // These four promises are the substance of the record. Wording may be
  // rewritten by counsel -- which changes the hash and must bump the version --
  // but the substance has to survive any rewrite.
  it('states rights, no-sharing, takedown and indemnity', () => {
    const terms = buildSermonAttestationTerms({ churchName: 'Grace Chapel' })
    expect(terms).toMatch(/right/i)
    expect(terms).toMatch(/never shared|not shared|no other church/i)
    expect(terms).toMatch(/remove|takedown|take down/i)
    expect(terms).toMatch(/indemnif/i)
  })

  it('is deterministic, so the hash is stable', () => {
    expect(buildSermonAttestationTerms({ churchName: 'X' })).toBe(
      buildSermonAttestationTerms({ churchName: 'X' })
    )
  })
})

describe('validateSermonAttestation', () => {
  it('accepts a ticked box with a matching hash', () => {
    expect(validate().status).toBe('ACCEPTED')
  })

  // An unticked box is not consent, whatever else was submitted alongside it.
  it('REGRESSION: rejects when the box was not ticked', () => {
    const result = validate({ acknowledged: false })
    expect(result.status).toBe('REJECTED')
    if (result.status === 'REJECTED') expect(result.reason).toMatch(/tick|confirm/i)
  })

  // Guards a client posting terms other than the ones it displayed. Without
  // this the stored "evidence" would be whatever the client chose to send.
  it('REGRESSION: rejects when the hash does not match the text', () => {
    const result = validate({ termsHash: 'deadbeef'.repeat(8) })
    expect(result.status).toBe('REJECTED')
    if (result.status === 'REJECTED') expect(result.reason).toMatch(/match|displayed/i)
  })

  it('has a version, so wording can change without invalidating old records', () => {
    expect(SERMON_TERMS_VERSION).toBeGreaterThanOrEqual(1)
    expect(Number.isInteger(SERMON_TERMS_VERSION)).toBe(true)
  })
})

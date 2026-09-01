import { credentialLabel, credentialWording, expiresAtFrom } from '@/lib/training/credential'

describe('credentialLabel', () => {
  // THE regression test for this subsystem. Calling something a CEU without
  // NBCC, APA or state-board approval is a false credentialing claim, and a
  // clinician who relied on it to satisfy a licence requirement would have a
  // real complaint. A partial claim is no claim.
  it('REGRESSION: only both fields together produce a continuing-education claim', () => {
    const cases: [string | null, string | null, string][] = [
      ['NBCC', 'ACEP-1234', 'CONTINUING_EDUCATION'],
      ['NBCC', null, 'TRAINING'],
      [null, 'ACEP-1234', 'TRAINING'],
      [null, null, 'TRAINING'],
    ]
    for (const [body, number, expected] of cases) {
      expect(credentialLabel({ accreditingBody: body, accreditationProviderNumber: number })).toBe(
        expected
      )
    }
  })

  it('REGRESSION: whitespace-only fields do not count as accreditation', () => {
    expect(
      credentialLabel({ accreditingBody: '   ', accreditationProviderNumber: 'ACEP-1234' })
    ).toBe('TRAINING')
    expect(credentialLabel({ accreditingBody: 'NBCC', accreditationProviderNumber: '' })).toBe(
      'TRAINING'
    )
  })
})

describe('credentialWording', () => {
  it('never says continuing education for an unaccredited course', () => {
    const wording = credentialWording('TRAINING').toLowerCase()
    expect(wording).toContain('training')
    expect(wording).not.toContain('ceu')
  })

  it('says continuing education when accredited', () => {
    expect(credentialWording('CONTINUING_EDUCATION').toLowerCase()).toContain(
      'continuing education'
    )
  })
})

describe('expiresAtFrom', () => {
  const completed = new Date('2026-09-01T00:00:00Z')

  it('adds the validity period', () => {
    expect(expiresAtFrom(completed, 24)?.toISOString()).toBe('2028-09-01T00:00:00.000Z')
  })

  it('handles a twelve-month period', () => {
    expect(expiresAtFrom(completed, 12)?.toISOString()).toBe('2027-09-01T00:00:00.000Z')
  })

  // Some training genuinely is one-off; a course with no period never lapses.
  it('returns null when the course sets no validity period', () => {
    expect(expiresAtFrom(completed, null)).toBeNull()
  })

  it('rejects a nonsensical period', () => {
    expect(() => expiresAtFrom(completed, 0)).toThrow()
    expect(() => expiresAtFrom(completed, -6)).toThrow()
    expect(() => expiresAtFrom(completed, 1.5)).toThrow()
  })

  it('handles a month-end completion without rolling into the wrong month', () => {
    // 31 Jan + 1 month must not become 3 March.
    const jan31 = new Date('2026-01-31T00:00:00Z')
    const result = expiresAtFrom(jan31, 1)
    expect(result?.toISOString().slice(0, 7)).toBe('2026-02')
  })
})

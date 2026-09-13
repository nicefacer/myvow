import { CLINICAL_NPP_V1 } from '@/lib/npp-text'

/**
 * The scope paragraph is the whole reason this notice exists in this form. A
 * notice that reads as covering the platform would pull ChatRestore, courses
 * and community into HIPAA -- surfaces with no covered-entity relationship,
 * no BAA chain and no minimum-necessary controls. These assertions are here
 * so a well-meaning copy edit cannot quietly widen it.
 */
describe('CLINICAL_NPP_V1', () => {
  it('names what it covers and what it does not', () => {
    expect(CLINICAL_NPP_V1.body).toContain('licensed clinical therapist')
    expect(CLINICAL_NPP_V1.body).toContain('ChatRestore')
    expect(CLINICAL_NPP_V1.body).toContain('does not cover')
  })

  it('carries the uses and disclosures a notice must state', () => {
    for (const heading of [
      'Treatment',
      'Payment',
      'Health Care Operations',
      'Required by Law',
      'Your Rights',
      'Complaints',
    ]) {
      expect(CLINICAL_NPP_V1.body).toContain(heading)
    }
  })

  it('states the effective date and a contact route for complaints', () => {
    expect(CLINICAL_NPP_V1.body).toMatch(/Effective/i)
    expect(CLINICAL_NPP_V1.body).toContain('privacy@myvow')
  })

  it('is plain ASCII, because non-ASCII is transliterated in this repo', () => {
    expect(/[^\x00-\x7F]/.test(CLINICAL_NPP_V1.body)).toBe(false)
  })
})

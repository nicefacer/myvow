import { shouldLockForCrisis, CRISIS_HOTLINES } from '@/lib/crisis-lock'

describe('shouldLockForCrisis', () => {
  it('locks on an urgent response', () => {
    expect(shouldLockForCrisis({ risk_level: 'urgent' })).toBe(true)
  })

  it('locks on a high-risk response', () => {
    expect(shouldLockForCrisis({ risk_level: 'high' })).toBe(true)
  })

  it('does not lock on an ordinary response', () => {
    expect(shouldLockForCrisis({ risk_level: 'low' })).toBe(false)
    expect(shouldLockForCrisis({ risk_level: 'moderate' })).toBe(false)
  })

  it('is case insensitive, because the field is stringly typed', () => {
    expect(shouldLockForCrisis({ risk_level: 'URGENT' })).toBe(true)
  })

  // A safety escalation the server flagged must lock even if risk_level is
  // missing or malformed: the two fields disagreeing is exactly when the
  // conservative reading matters.
  it('locks when the server flagged a safety escalation', () => {
    expect(
      shouldLockForCrisis({ human_escalation: { required: true, category: 'SAFETY' } })
    ).toBe(true)
  })

  it('does not lock for a non-safety escalation', () => {
    expect(
      shouldLockForCrisis({ human_escalation: { required: true, category: 'BILLING' } })
    ).toBe(false)
  })

  it('handles null and undefined without throwing', () => {
    expect(shouldLockForCrisis(null)).toBe(false)
    expect(shouldLockForCrisis(undefined)).toBe(false)
    expect(shouldLockForCrisis({})).toBe(false)
  })
})

describe('CRISIS_HOTLINES', () => {
  it('carries the three numbers the disclosure names', () => {
    const numbers = CRISIS_HOTLINES.map((h) => h.number)
    expect(numbers).toContain('911')
    expect(numbers).toContain('988')
    expect(numbers).toContain('1-800-799-7233')
  })

  it('gives every hotline a dialable tel: link', () => {
    for (const h of CRISIS_HOTLINES) expect(h.href).toMatch(/^tel:/)
  })

  it('labels every hotline', () => {
    for (const h of CRISIS_HOTLINES) expect(h.label.length).toBeGreaterThan(3)
  })
})

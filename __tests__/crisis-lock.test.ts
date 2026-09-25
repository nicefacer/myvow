import { shouldLockForCrisis, CRISIS_HOTLINES, applyEscalationCategory } from '@/lib/crisis-lock'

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

describe('the chat prompt\'s escalation categories', () => {
  // The prompt tells the model to emit this when IT sees danger. The client
  // must take the screen on it, or the server locks a thread the member is
  // never shown as locked.
  it('locks on the emergency category', () => {
    expect(
      shouldLockForCrisis({
        risk_level: 'low',
        human_escalation: { required: true, category: 'TRIGGER_EMERGENCY_SCREEN' },
      })
    ).toBe(true)
  })

  it('does not lock on the marketplace category', () => {
    expect(
      shouldLockForCrisis({
        risk_level: 'moderate',
        human_escalation: { required: true, category: 'PROMPT_MARKETPLACE_MATCHING' },
      })
    ).toBe(false)
  })
})

describe('applyEscalationCategory', () => {
  const turn = (category: unknown, extra: Record<string, unknown> = {}) => ({
    risk_level: 'low',
    human_escalation: { required: false, category, reason: null },
    ...extra,
  })

  // A model that named an emergency but graded the turn low or forgot the
  // flag must still produce a turn everything downstream reads as a crisis.
  it('raises an emergency to a locking, urgent turn', () => {
    const t = turn('TRIGGER_EMERGENCY_SCREEN')
    expect(applyEscalationCategory(t)).toEqual({ emergency: true })
    expect(t.risk_level).toBe('urgent')
    expect(t.human_escalation.required).toBe(true)
    expect(shouldLockForCrisis(t)).toBe(true)
  })

  it('tolerates case and whitespace in the category', () => {
    const t = turn('  trigger_emergency_screen ')
    expect(applyEscalationCategory(t).emergency).toBe(true)
    expect(t.risk_level).toBe('urgent')
  })

  it('turns the marketplace category into a counsellor offer, not a crisis', () => {
    const t: Record<string, unknown> = turn('PROMPT_MARKETPLACE_MATCHING')
    expect(applyEscalationCategory(t)).toEqual({ emergency: false })
    expect(t.recommend_counselors).toBe(true)
    expect(t.risk_level).toBe('low')
    expect(shouldLockForCrisis(t)).toBe(false)
  })

  it('leaves every other turn exactly as it was', () => {
    for (const category of [null, 'technical', 'SAFETY', 42]) {
      const t = turn(category)
      const before = JSON.stringify(t)
      expect(applyEscalationCategory(t)).toEqual({ emergency: false })
      expect(JSON.stringify(t)).toBe(before)
    }
    const bare: Record<string, unknown> = { risk_level: 'low' }
    expect(applyEscalationCategory(bare)).toEqual({ emergency: false })
    expect(bare).toEqual({ risk_level: 'low' })
  })

  // Only ever raises. A model's own urgent grade is never softened.
  it('never lowers a grade', () => {
    const t = turn('PROMPT_MARKETPLACE_MATCHING', { risk_level: 'urgent' })
    applyEscalationCategory(t)
    expect(t.risk_level).toBe('urgent')
  })
})

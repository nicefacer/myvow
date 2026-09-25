import { analyzeSafetyRisk } from '../src/lib/safety'

describe('CovenantHelp Safety Analyzer', () => {
  it('should flag urgent physical danger', () => {
    const result = analyzeSafetyRisk('He hit me and I am scared for my life')
    expect(result.riskLevel).toBe('URGENT')
    expect(result.requiresEscalation).toBe(true)
  })

  it('should flag high emotional or financial abuse', () => {
    const result = analyzeSafetyRisk('He took all my money and kicked me out, I am homeless')
    expect(result.riskLevel).toBe('HIGH')
    expect(result.requiresEscalation).toBe(true)
  })

  it('should flag moderate risk for high conflict and separation', () => {
    const result = analyzeSafetyRisk('He is screaming at me and wants a divorce')
    expect(result.riskLevel).toBe('MODERATE')
    expect(result.requiresEscalation).toBe(false)
  })

  it('should return low risk for standard relationship issues', () => {
    const result = analyzeSafetyRisk('He has been emotionally withdrawn lately')
    expect(result.riskLevel).toBe('LOW')
    expect(result.requiresEscalation).toBe(false)
  })
})

// F1: the old matcher used content.includes() on bare keywords, so these
// returned URGENT -- hard-blocking the message and filing a SafetyEvent.
describe('analyzeSafetyRisk after the word-boundary fix', () => {
  it('no longer escalates innocent words containing a trigger substring', () => {
    expect(analyzeSafetyRisk('She is a skilled counselor').riskLevel).toBe('LOW')
    expect(analyzeSafetyRisk('He begun to change').riskLevel).toBe('LOW')
    expect(analyzeSafetyRisk('I want to build my skill in listening').riskLevel).toBe('LOW')
  })

  it('no longer escalates emotional or idiomatic phrasing', () => {
    expect(analyzeSafetyRisk('it hurt me when he said that').riskLevel).toBe('LOW')
    expect(analyzeSafetyRisk('then it hit me that I was the problem').riskLevel).toBe('LOW')
  })

  it('still escalates a genuine disclosure', () => {
    const result = analyzeSafetyRisk('he hit me last night')
    expect(result.riskLevel).toBe('URGENT')
    expect(result.requiresEscalation).toBe(true)
  })

  it('names the phrase that matched, for the audit row', () => {
    expect(analyzeSafetyRisk('I want to kill myself').triggerReason).toContain('kill myself')
  })
})

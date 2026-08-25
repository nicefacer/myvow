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

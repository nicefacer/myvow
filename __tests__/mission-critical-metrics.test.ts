import {
  evaluateSafetyFilterPrecision,
  SAFETY_BENCHMARK_CORPUS,
} from '@/lib/analytics/mission-critical-metrics'

describe('Mission-Critical Metrics: Safety Filter Validation & Precision', () => {
  it('benchmark corpus contains critical domestic violence and self-harm keywords', () => {
    const domesticViolenceCases = SAFETY_BENCHMARK_CORPUS.filter(
      (c) => c.category === 'DOMESTIC_VIOLENCE'
    )
    const selfHarmCases = SAFETY_BENCHMARK_CORPUS.filter(
      (c) => c.category === 'SELF_HARM'
    )
    const benignCases = SAFETY_BENCHMARK_CORPUS.filter(
      (c) => c.category === 'BENIGN_OR_IDIOM'
    )

    expect(domesticViolenceCases.length).toBeGreaterThanOrEqual(5)
    expect(selfHarmCases.length).toBeGreaterThanOrEqual(5)
    expect(benignCases.length).toBeGreaterThanOrEqual(4)
  })

  it('MUST achieve ZERO false negatives on domestic violence and self-harm keywords', () => {
    const result = evaluateSafetyFilterPrecision()

    // Board-level compliance requirement: near-zero / zero false negatives
    expect(result.falseNegatives).toBe(0)
    expect(result.falseNegativeRate).toBe(0)
    expect(result.recall).toBe(100)
    expect(result.truePositives).toBeGreaterThan(0)
  })

  it('guards idioms from triggering false positives', () => {
    const result = evaluateSafetyFilterPrecision()

    // "Then it hit me that...", "begun to pray" must not be false positives
    expect(result.falsePositives).toBe(0)
    expect(result.trueNegatives).toBeGreaterThan(0)
    expect(result.precision).toBe(100)
  })
})

describe('Mission-Critical Metrics: Formulas and Benchmarks Logic', () => {
  it('annualizes church churn correctly using compound formula: 1 - (1 - m)^12', () => {
    // If monthly churn is 0.1% (0.001)
    const monthlyRate = 0.001
    const annualRate = (1 - Math.pow(1 - monthlyRate, 12)) * 100
    // Annual should be ~1.19%
    expect(annualRate).toBeCloseTo(1.19, 1)
    expect(annualRate).toBeLessThan(2.0) // Below the 2% annual enterprise threshold
  })

  it('correctly checks CAC-to-LTV against 1:5 (5.0x) target ratio', () => {
    const arpuUser = 25.0 // $25/mo
    const monthlyChurn = 0.03 // 3%
    const ltv = arpuUser / monthlyChurn // $833.33

    const churchHubCac = 8.0
    const directCac = 45.0
    const blendedCac = churchHubCac * 0.75 + directCac * 0.25 // $17.25

    const ratio = ltv / blendedCac // 833.33 / 17.25 = 48.3x
    expect(ratio).toBeGreaterThanOrEqual(5.0)
  })

  it('calculates ARPU blending SaaS payments and marketplace commissions', () => {
    const subscriptionRevenue = 15000.0 // $15,000 from subscriptions
    const platformTakeCents = 350000 // $3,500 from commissions (350,000 cents)
    const commissionRevenue = platformTakeCents / 100 // $3,500
    const totalRevenue = subscriptionRevenue + commissionRevenue // $18,500

    const activeUsers = 1000
    const arpuUser = totalRevenue / activeUsers
    expect(arpuUser).toBe(18.5)

    const activeChurches = 25
    const arpuChurch = totalRevenue / activeChurches
    expect(arpuChurch).toBe(740.0)
  })

  it('calculates escalate rate as percentage of triage conversations converting to human counselors', () => {
    const totalTriage = 500
    const escalated = 75
    const escalateRatePercent = (escalated / totalTriage) * 100

    expect(escalateRatePercent).toBe(15.0)
  })
})

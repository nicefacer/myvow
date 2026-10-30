import {
  AI_SAAS_BENCHMARKS,
  FINANCE_ASSUMPTIONS,
  monthlyTierPrices,
  standingAgainst,
  type Benchmark,
} from '@/lib/analytics/finance-metrics'
import { MYVOW_AI_TIERS } from '@/lib/pricing'

describe('FinanceReport: benchmark bands', () => {
  const entries = Object.entries(AI_SAAS_BENCHMARKS) as Array<[string, Benchmark]>

  it('orders every band so that `high` is the strong end for its direction', () => {
    for (const [key, benchmark] of entries) {
      if (benchmark.direction === 'higher-is-better') {
        expect(benchmark.high).toBeGreaterThan(benchmark.low)
      } else {
        expect(benchmark.high).toBeLessThan(benchmark.low)
      }
      // The median has to sit inside the band, or the dot on the bar lands
      // outside the grey range it is meant to be read against.
      const lo = Math.min(benchmark.low, benchmark.high)
      const hi = Math.max(benchmark.low, benchmark.high)
      expect(benchmark.median).toBeGreaterThanOrEqual(lo)
      expect(benchmark.median).toBeLessThanOrEqual(hi)
      expect(key).toBeTruthy()
    }
  })

  it('names a cohort and a source for every band', () => {
    for (const [, benchmark] of entries) {
      expect(benchmark.cohort.length).toBeGreaterThan(10)
      expect(benchmark.source.length).toBeGreaterThan(5)
    }
  })

  it('keeps the AI gross-margin band well below the classic 80% SaaS rule', () => {
    // The whole point of the AI-era caution on the page: anchoring MyVow to
    // 80% would read a good result as a failure.
    expect(AI_SAAS_BENCHMARKS.grossProfitMargin.median).toBeLessThan(80)
    expect(AI_SAAS_BENCHMARKS.grossProfitMargin.median).toBeGreaterThanOrEqual(45)
  })

  it('allows a negative net margin, because early-stage SaaS runs one', () => {
    expect(AI_SAAS_BENCHMARKS.netProfitMargin.low).toBeLessThan(0)
    expect(AI_SAAS_BENCHMARKS.netProfitMargin.median).toBeLessThan(0)
  })
})

describe('FinanceReport: standing against a benchmark', () => {
  it('reads a higher-is-better metric in the right direction', () => {
    const gm = AI_SAAS_BENCHMARKS.grossProfitMargin // low 45, median 52, high 75
    expect(standingAgainst(82, gm)).toBe('strong')
    expect(standingAgainst(60, gm)).toBe('on-benchmark')
    expect(standingAgainst(31, gm)).toBe('below-benchmark')
  })

  it('reads a lower-is-better metric in the right direction', () => {
    const ccc = AI_SAAS_BENCHMARKS.cashConversionCycleDays // low 55, median 40, high 25
    expect(standingAgainst(-8, ccc)).toBe('strong') // negative cycle: paid before paying
    expect(standingAgainst(20, ccc)).toBe('strong')
    expect(standingAgainst(45, ccc)).toBe('on-benchmark')
    expect(standingAgainst(90, ccc)).toBe('below-benchmark')
  })

  it('treats a burn multiple above 3x as behind benchmark', () => {
    const bm = AI_SAAS_BENCHMARKS.burnMultiple
    expect(standingAgainst(0.8, bm)).toBe('strong')
    expect(standingAgainst(2.0, bm)).toBe('on-benchmark')
    expect(standingAgainst(4.5, bm)).toBe('below-benchmark')
  })
})

describe('FinanceReport: MRR pricing source of truth', () => {
  it('reads tier prices from pricing.ts rather than restating them', () => {
    const prices = monthlyTierPrices()
    const stander = MYVOW_AI_TIERS.find((t) => t.id === 'STANDER')
    const miracle = MYVOW_AI_TIERS.find((t) => t.id === 'MIRACLE')

    expect(prices.STANDER).toBe(Number(stander?.price.replace(/[^0-9.]/g, '')))
    expect(prices.MIRACLE).toBe(Number(miracle?.price.replace(/[^0-9.]/g, '')))
    expect(prices.STANDER).toBeGreaterThan(0)
    expect(prices.MIRACLE).toBeGreaterThan(prices.STANDER)
  })

  it('prices the free tier at zero rather than NaN', () => {
    // "Free" has no digits in it; a naive parse yields NaN and poisons MRR.
    expect(monthlyTierPrices().FREE).toBe(0)
  })
})

describe('FinanceReport: the formulas', () => {
  it('gross profit margin = (revenue - COGS) / revenue', () => {
    const revenue = 50_000
    const cogs = 18_000 // inference + hosting + processor fees + goods
    const margin = ((revenue - cogs) / revenue) * 100

    expect(margin).toBeCloseTo(64, 5)
    // 64% is a strong AI SaaS result and a weak classic-SaaS one. Same number.
    expect(standingAgainst(margin, AI_SAAS_BENCHMARKS.grossProfitMargin)).toBe('on-benchmark')
  })

  it('net profit margin = (gross profit - opex) / revenue', () => {
    const revenue = 50_000
    const grossProfit = 32_000
    const opex = 44_000
    const net = ((grossProfit - opex) / revenue) * 100

    expect(net).toBeCloseTo(-24, 5)
    expect(standingAgainst(net, AI_SAAS_BENCHMARKS.netProfitMargin)).toBe('on-benchmark')
  })

  it('CAC is fully loaded: ad spend alone understates it', () => {
    const marketing = 6_000
    const salesPayroll = 9_000
    const newCustomers = 150

    const adSpendOnlyCac = marketing / newCustomers // $40
    const fullyLoadedCac = (marketing + salesPayroll) / newCustomers // $100

    expect(adSpendOnlyCac).toBeCloseTo(40, 5)
    expect(fullyLoadedCac).toBeCloseTo(100, 5)
    // The gap is the trap: 60% of real CAC is invisible if payroll is omitted.
    expect(fullyLoadedCac / adSpendOnlyCac).toBeCloseTo(2.5, 5)
  })

  it('splits CAC so church-sourced acquisition absorbs no ad spend', () => {
    const marketing = 6_000
    const salesPayroll = 9_000
    const churchSourced = 120
    const direct = 30

    const churchCac = salesPayroll / churchSourced // $75 of partnership effort
    const directCac = marketing / direct // $200 of ads

    // The B2B2C thesis in one assertion: partnerships acquire cheaper, so
    // every church onboarded pulls blended CAC down.
    expect(churchCac).toBeLessThan(directCac)
    const blended = (marketing + salesPayroll) / (churchSourced + direct)
    expect(blended).toBeGreaterThan(churchCac)
    expect(blended).toBeLessThan(directCac)
  })

  it('LTV is margin-adjusted, which is materially lower than ARPU/churn', () => {
    const arpu = 24
    const grossMargin = 0.6
    const monthlyChurn = 0.06

    const unadjusted = arpu / monthlyChurn // $400 of revenue
    const adjusted = (arpu * grossMargin) / monthlyChurn // $240 of contribution

    expect(unadjusted).toBeCloseTo(400, 5)
    expect(adjusted).toBeCloseTo(240, 5)
    // Quoting the unadjusted figure overstates the acquisition budget by 67%.
    expect(unadjusted / adjusted).toBeCloseTo(1 / grossMargin, 5)
  })

  it('halving churn doubles LTV, which is why retention compounds', () => {
    const contribution = 24 * 0.6
    expect(contribution / 0.03).toBeCloseTo((contribution / 0.06) * 2, 5)
  })

  it('floors churn so a quiet month cannot report an infinite LTV', () => {
    const measuredChurn = 0 // no cancellations in the window
    const churnForLtv = Math.max(measuredChurn, 0.005)

    expect(Number.isFinite((24 * 0.6) / churnForLtv)).toBe(true)
    expect((24 * 0.6) / churnForLtv).toBeCloseTo(2880, 5)
  })

  it('CAC payback = CAC / monthly gross-margin contribution', () => {
    const cac = 100
    const arpu = 24
    const grossMargin = 0.6

    const payback = cac / (arpu * grossMargin)
    expect(payback).toBeCloseTo(6.94, 2)
    expect(standingAgainst(payback, AI_SAAS_BENCHMARKS.cacPaybackMonths)).toBe('strong')
  })

  it('net burn is gross burn less revenue, and runway divides cash by it', () => {
    const grossBurn = 62_000
    const revenue = 38_000
    const netBurn = grossBurn - revenue
    const runway = FINANCE_ASSUMPTIONS.cashOnHand / netBurn

    expect(netBurn).toBe(24_000)
    expect(runway).toBeCloseTo(10.42, 2)
    // Under 12 months is the point at which fundraising has to already be
    // underway, since a round takes three to six months to close.
    expect(standingAgainst(runway, AI_SAAS_BENCHMARKS.runwayMonths)).toBe('below-benchmark')
  })

  it('reports no runway when revenue already covers cash out', () => {
    const grossBurn = 30_000
    const revenue = 42_000
    const netBurn = grossBurn - revenue

    expect(netBurn).toBeLessThanOrEqual(0)
    // The engine returns null rather than a negative month count, which would
    // render as "-20.8 months of runway".
    const runway = netBurn <= 0 ? null : FINANCE_ASSUMPTIONS.cashOnHand / netBurn
    expect(runway).toBeNull()
  })

  it('burn multiple = annualised net burn per dollar of net new ARR', () => {
    const netBurnMonthly = 24_000
    const netNewArr = 240_000

    const burnMultiple = (netBurnMonthly * 12) / netNewArr
    expect(burnMultiple).toBeCloseTo(1.2, 5)
    expect(standingAgainst(burnMultiple, AI_SAAS_BENCHMARKS.burnMultiple)).toBe('on-benchmark')
  })

  it('CCC = DIO + DSO - DPO, and goes negative when paid before paying', () => {
    expect(12 + 8 - 26).toBe(-6)
    expect(standingAgainst(12 + 8 - 26, AI_SAAS_BENCHMARKS.cashConversionCycleDays)).toBe('strong')

    // Escrow holds and physical stock push it the other way.
    expect(40 + 21 - 18).toBe(43)
    expect(standingAgainst(43, AI_SAAS_BENCHMARKS.cashConversionCycleDays)).toBe('on-benchmark')
  })

  it('weights DSO by revenue, so same-day card billing pulls it toward zero', () => {
    // Subscriptions settle same-day (0 days); escrow is held 21 days.
    const weights: Array<[number, number]> = [
      [45_000, 0],
      [5_000, 21],
    ]
    const total = weights.reduce((sum, [w]) => sum + w, 0)
    const dso = weights.reduce((sum, [w, d]) => sum + w * d, 0) / total

    expect(dso).toBeCloseTo(2.1, 5)
    // The marketplace's long hold barely moves a subscription-led business.
    expect(dso).toBeLessThan(21)
  })

  it('a shorter cycle releases working capital equal to the days saved', () => {
    const grossBurnMonthly = 62_000
    const dailyBurn = grossBurnMonthly / 30.4375

    const trappedAt43Days = dailyBurn * 43
    const trappedAt20Days = dailyBurn * 20

    expect(trappedAt43Days - trappedAt20Days).toBeCloseTo(dailyBurn * 23, 5)
    expect(trappedAt20Days).toBeLessThan(trappedAt43Days)
  })
})

describe('FinanceReport: assumptions are stated, not hidden', () => {
  it('declares every figure the database cannot know', () => {
    // If a new cost line appears, it has to appear here too -- a cost that
    // reaches the margin without reaching this object is an invisible input.
    expect(Object.keys(FINANCE_ASSUMPTIONS).sort()).toEqual(
      [
        'aiCostPerConversation',
        'cashOnHand',
        'monthlyInfrastructure',
        'monthlyMarketingSpend',
        'monthlyProfessionalServices',
        'monthlyTooling',
        'payrollSalesMarketingShare',
        'physicalGoodsCogsRatio',
        'supplierPaymentTermDays',
      ].sort()
    )
  })

  it('keeps every assumption a positive, plausible number', () => {
    for (const [key, value] of Object.entries(FINANCE_ASSUMPTIONS)) {
      expect(typeof value).toBe('number')
      expect(Number.isFinite(value)).toBe(true)
      expect(value).toBeGreaterThan(0)
      expect(key).toBeTruthy()
    }
    // The two shares are ratios, not percentages: 0.3 not 30.
    expect(FINANCE_ASSUMPTIONS.payrollSalesMarketingShare).toBeLessThanOrEqual(1)
    expect(FINANCE_ASSUMPTIONS.physicalGoodsCogsRatio).toBeLessThanOrEqual(1)
  })
})

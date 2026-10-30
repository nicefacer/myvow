import {
  assumptionsToDraft,
  draftToColumns,
  rowToAssumptions,
  type FinanceInputDraft,
} from '@/lib/analytics/finance-inputs'
import {
  FINANCE_ASSUMPTIONS,
  measureBurnFromSnapshots,
  type CashSnapshot,
} from '@/lib/analytics/finance-metrics'

function snapshot(isoDate: string, dollars: number): CashSnapshot {
  return {
    id: isoDate,
    observedOn: new Date(`${isoDate}T00:00:00.000Z`),
    cashOnHandCents: Math.round(dollars * 100),
    note: null,
  }
}

describe('Finance inputs: unit conversion at the boundary', () => {
  const draft: FinanceInputDraft = {
    cashOnHand: 312_450.75,
    monthlyInfrastructure: 2_400,
    monthlyTooling: 1_200,
    monthlyMarketingSpend: 6_000,
    monthlyProfessionalServices: 3_500,
    aiCostPerConversation: 0.085,
    payrollSalesMarketingSharePercent: 30,
    physicalGoodsCogsRatioPercent: 42,
    supplierPaymentTermDays: 30,
  }

  it('stores money as integer cents', () => {
    const columns = draftToColumns(draft)
    expect(columns.cashOnHandCents).toBe(31_245_075)
    expect(columns.monthlyInfrastructureCents).toBe(240_000)
    expect(Number.isInteger(columns.cashOnHandCents)).toBe(true)
  })

  it('stores inference cost as micro-dollars, not cents', () => {
    // $0.085 is a fraction of a cent. Rounding it to 9 cents would overstate
    // the inference line by ~6%, on the one cost that decides AI gross margin.
    const columns = draftToColumns(draft)
    expect(columns.aiCostPerConversationMicros).toBe(85_000)
    expect(columns.aiCostPerConversationMicros / 1_000_000).toBeCloseTo(0.085, 10)
  })

  it('stores shares as basis points so a share is an integer', () => {
    const columns = draftToColumns(draft)
    expect(columns.payrollSalesMarketingShareBps).toBe(3_000)
    expect(columns.physicalGoodsCogsRatioBps).toBe(4_200)
  })

  it('round-trips a draft through the columns without drift', () => {
    const back = rowToAssumptions(draftToColumns(draft))

    expect(back.cashOnHand).toBeCloseTo(draft.cashOnHand, 10)
    expect(back.aiCostPerConversation).toBeCloseTo(draft.aiCostPerConversation, 10)
    // Percent in, ratio out: 30% is stored as 3000 bps and read as 0.3.
    expect(back.payrollSalesMarketingShare).toBeCloseTo(0.3, 10)
    expect(back.physicalGoodsCogsRatio).toBeCloseTo(0.42, 10)
    expect(back.supplierPaymentTermDays).toBe(30)
  })

  it('round-trips the code defaults, so the form prefills what is in force', () => {
    const back = rowToAssumptions(draftToColumns(assumptionsToDraft(FINANCE_ASSUMPTIONS)))
    expect(back).toEqual(FINANCE_ASSUMPTIONS)
  })

  it('converts a ratio to a percentage for the form, not the other way round', () => {
    // The form says "30", the engine wants 0.3. Getting this backwards would
    // make sales payroll 100x total payroll and CAC a rounding error.
    const asDraft = assumptionsToDraft(FINANCE_ASSUMPTIONS)
    expect(asDraft.payrollSalesMarketingSharePercent).toBeCloseTo(30, 10)
    expect(FINANCE_ASSUMPTIONS.payrollSalesMarketingShare).toBeCloseTo(0.3, 10)
  })
})

describe('Finance inputs: burn measured from bank readings', () => {
  it('needs two readings', () => {
    expect(measureBurnFromSnapshots([])).toBeNull()
    expect(measureBurnFromSnapshots([snapshot('2026-10-01', 250_000)])).toBeNull()
  })

  it('refuses readings less than a week apart as noise', () => {
    // One payroll run inside three days annualises to a $600k/mo burn rate.
    const tooClose = [snapshot('2026-10-01', 250_000), snapshot('2026-10-04', 190_000)]
    expect(measureBurnFromSnapshots(tooClose)).toBeNull()
  })

  it('measures burn across the span and scales it to a month', () => {
    const measured = measureBurnFromSnapshots([
      snapshot('2026-09-30', 250_000),
      snapshot('2026-10-30', 220_000),
    ])

    expect(measured).not.toBeNull()
    expect(measured?.daysBetween).toBe(30)
    // $30,000 over 30 days, scaled to 30.4375 days in an average month.
    expect(measured?.netBurnMonthly).toBeCloseTo(30_437.5, 1)
    expect(measured?.snapshotCount).toBe(2)
  })

  it('uses the extremes of the series, not the first pair given', () => {
    const measured = measureBurnFromSnapshots([
      snapshot('2026-10-15', 235_000),
      snapshot('2026-09-30', 250_000),
      snapshot('2026-10-30', 220_000),
    ])

    expect(measured?.from.cashOnHand).toBe(250_000)
    expect(measured?.to.cashOnHand).toBe(220_000)
    expect(measured?.snapshotCount).toBe(3)
  })

  it('reports a rising balance as negative burn, not as burn', () => {
    const measured = measureBurnFromSnapshots([
      snapshot('2026-09-30', 220_000),
      snapshot('2026-10-30', 250_000),
    ])

    // Cash went up. Burn is negative, which the engine reads as profitable and
    // reports as unbounded runway rather than a negative month count.
    expect(measured?.netBurnMonthly).toBeLessThan(0)
    expect(measured?.latestCashOnHand).toBe(250_000)
  })

  it('takes the latest reading as cash on hand, whatever order they arrive in', () => {
    const measured = measureBurnFromSnapshots([
      snapshot('2026-10-30', 220_000),
      snapshot('2026-09-30', 250_000),
    ])
    expect(measured?.latestCashOnHand).toBe(220_000)
  })

  it('computes the same burn from a longer span, given a steady drop', () => {
    // $10k/month over three months must not read differently from one month.
    const quarter = measureBurnFromSnapshots([
      snapshot('2026-07-31', 250_000),
      snapshot('2026-10-30', 220_000),
    ])
    expect(quarter?.netBurnMonthly).toBeGreaterThan(9_000)
    expect(quarter?.netBurnMonthly).toBeLessThan(11_500)
  })
})

describe('Finance inputs: why both burn figures exist', () => {
  it('shows how an unentered cost flatters the derived figure', () => {
    // The trap this system exists to catch: a cost nobody entered does not
    // appear as a gap, it appears as a healthier burn rate.
    const enteredCosts = 2_400 + 1_200 + 6_000 + 3_500 // no payroll taxes, no refunds
    const revenue = 50_000
    const derivedNetBurn = enteredCosts + 38_000 - revenue // $1,100

    const measuredNetBurn = 15_488 // what the bank actually did

    const variance =
      ((derivedNetBurn - measuredNetBurn) / Math.abs(measuredNetBurn)) * 100

    expect(derivedNetBurn).toBeLessThan(measuredNetBurn)
    // A 93% understatement, and the derived runway would be 14x too long.
    expect(variance).toBeLessThan(-80)
    expect(250_000 / derivedNetBurn).toBeGreaterThan(200) // "227 months of runway"
    expect(250_000 / measuredNetBurn).toBeLessThan(20) // the truth
  })

  it('treats a variance over 15% as the threshold worth flagging', () => {
    const flag = (derived: number, measured: number) =>
      Math.abs(((derived - measured) / Math.abs(measured)) * 100) > 15

    expect(flag(15_000, 15_488)).toBe(false) // costs reconcile
    expect(flag(9_000, 15_488)).toBe(true) // a cost line is missing
    expect(flag(22_000, 15_488)).toBe(true) // a cost is double-counted
  })
})

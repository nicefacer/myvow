import { render, screen } from '@testing-library/react'
import { FinanceReportDashboard } from '@/components/admin/FinanceReportDashboard'
import { AI_SAAS_BENCHMARKS, FINANCE_ASSUMPTIONS } from '@/lib/analytics/finance-metrics'
import type { FinanceMetricsResult } from '@/lib/analytics/finance-metrics'

/**
 * The page itself cannot be rendered here -- it is a server component that
 * queries Postgres. This covers the half that can actually break visually:
 * the client dashboard, given a result object the engine would produce.
 */

// The dashboard refetches on a period change; nothing in these tests changes
// the period, but jsdom has no fetch and an unhandled rejection would fail the
// suite on the initial effect.
beforeAll(() => {
  global.fetch = jest.fn(() =>
    Promise.resolve({ ok: true, json: () => Promise.resolve(fixture) } as Response)
  ) as unknown as typeof fetch
})

const fixture: FinanceMetricsResult = {
  period: {
    startDate: '2026-09-30T00:00:00.000Z',
    endDate: '2026-10-30T00:00:00.000Z',
    days: 30,
  },
  assumptions: FINANCE_ASSUMPTIONS,
  inputsEntered: true,
  revenue: {
    subscriptionRevenue: 41_200,
    marketplacePlatformTake: 5_600,
    shopAdminFees: 820,
    ownProductSales: 1_900,
    coursePlatformTake: 480,
    totalRevenue: 50_000,
    grossMerchandiseValue: 93_400,
    monthlyRecurringRevenue: 44_000,
    annualRecurringRevenue: 528_000,
    recurringShareOfRevenuePercent: 82.4,
    refundsAndChargebacks: 1_150,
    basis: 'measured',
  },
  grossProfit: {
    revenue: 50_000,
    processorFees: 1_450,
    aiInferenceCost: 11_900,
    infrastructureCost: 2_400,
    physicalGoodsCost: 798,
    totalCogs: 16_548,
    grossProfit: 33_452,
    grossProfitMarginPercent: 66.9,
    inferenceShareOfRevenuePercent: 23.8,
    benchmark: AI_SAAS_BENCHMARKS.grossProfitMargin,
    standing: 'on-benchmark',
    basis: 'blended',
  },
  netProfit: {
    grossProfit: 33_452,
    payrollCost: 38_000,
    marketingCost: 6_000,
    toolingCost: 1_200,
    professionalServicesCost: 3_500,
    goodwillPayments: 240,
    totalOperatingExpenses: 48_940,
    netProfit: -15_488,
    netProfitMarginPercent: -31,
    benchmark: AI_SAAS_BENCHMARKS.netProfitMargin,
    standing: 'on-benchmark',
    basis: 'blended',
  },
  cac: {
    marketingSpend: 6_000,
    salesAndMarketingPayroll: 11_400,
    totalAcquisitionSpend: 17_400,
    newCustomers: 150,
    newChurchSourcedCustomers: 118,
    newDirectCustomers: 32,
    blendedCac: 116,
    churchSourcedCac: 96.61,
    directCac: 187.5,
    cacPaybackMonths: 7.2,
    paybackBenchmark: AI_SAAS_BENCHMARKS.cacPaybackMonths,
    paybackStanding: 'strong',
    basis: 'blended',
  },
  ltv: {
    arpuMonthly: 24,
    grossMarginPercent: 66.9,
    monthlyChurnRatePercent: 5.4,
    averageCustomerLifetimeMonths: 18.5,
    lifetimeValue: 297.33,
    unadjustedLifetimeValue: 444.44,
    ltvToCacRatio: 2.6,
    ratioBenchmark: AI_SAAS_BENCHMARKS.ltvToCacRatio,
    ratioStanding: 'below-benchmark',
    churnBenchmark: AI_SAAS_BENCHMARKS.monthlyChurnRate,
    churnStanding: 'on-benchmark',
    basis: 'blended',
  },
  burnRate: {
    monthlyCashOut: 65_488,
    monthlyCashIn: 50_000,
    grossBurnMonthly: 65_488,
    netBurnMonthly: 15_488,
    derivedNetBurnMonthly: 15_488,
    measured: null,
    varianceVsMeasuredPercent: null,
    cashOnHandSource: 'entered',
    cashOnHand: 250_000,
    runwayMonths: 16.1,
    burnMultiple: 1.45,
    netNewArr: 128_160,
    isProfitable: false,
    runwayBenchmark: AI_SAAS_BENCHMARKS.runwayMonths,
    runwayStanding: 'on-benchmark',
    burnMultipleBenchmark: AI_SAAS_BENCHMARKS.burnMultiple,
    burnMultipleStanding: 'on-benchmark',
    basis: 'blended',
  },
  cashConversionCycle: {
    daysInventoryOutstanding: 12.4,
    daysSalesOutstanding: 3.1,
    daysPayableOutstanding: 21.8,
    cashConversionCycleDays: -6.3,
    cashTrappedInCycle: 0,
    inventoryValue: 9_800,
    dsoComponents: {
      subscriptionDays: 0,
      escrowHoldDays: 21.4,
      shopSettlementDays: 4.2,
      courseHoldDays: 7,
    },
    benchmark: AI_SAAS_BENCHMARKS.cashConversionCycleDays,
    standing: 'strong',
    basis: 'blended',
  },
}

describe('FinanceReportDashboard', () => {
  it('names all seven metrics the report exists to show', () => {
    render(<FinanceReportDashboard initialData={fixture} />)

    // "Revenue" is also a line label inside two other cards, so match the
    // card titles rather than the first occurrence anywhere.
    for (const name of [
      'Revenue',
      'Gross Profit Margin',
      'Net Profit Margin',
      'Customer Acquisition Cost',
      'Customer Lifetime Value',
      'Burn Rate',
      'Cash Conversion Cycle',
    ]) {
      expect(screen.getAllByText(name).length).toBeGreaterThan(0)
    }
  })

  it('shows the acronyms the brief asked for', () => {
    render(<FinanceReportDashboard initialData={fixture} />)

    // Each acronym renders in its card's chip; CAC and LTV also appear in
    // line labels, so assert presence rather than uniqueness.
    expect(screen.getAllByText('CAC').length).toBeGreaterThan(0)
    expect(screen.getAllByText('LTV').length).toBeGreaterThan(0)
    expect(screen.getAllByText('CCC').length).toBeGreaterThan(0)
  })

  it('prints a formula for every metric', () => {
    render(<FinanceReportDashboard initialData={fixture} />)

    expect(screen.getByText(/Revenue = subscriptions \+ marketplace platform take/)).toBeInTheDocument()
    expect(screen.getByText(/Gross Profit Margin = \(Revenue − COGS\) ÷ Revenue × 100/)).toBeInTheDocument()
    expect(screen.getByText(/Net Profit Margin = \(Gross Profit − Operating Expenses\) ÷ Revenue × 100/)).toBeInTheDocument()
    expect(screen.getByText(/CAC = \(Marketing spend \+ Sales & marketing payroll\) ÷ New customers acquired/)).toBeInTheDocument()
    expect(screen.getByText(/LTV = \(ARPU × Gross Margin %\) ÷ Monthly churn rate/)).toBeInTheDocument()
    expect(screen.getByText(/Net burn = Monthly cash out − Monthly cash in/)).toBeInTheDocument()
    expect(screen.getByText(/CCC = DIO \+ DSO − DPO/)).toBeInTheDocument()
  })

  it('explains how each metric keeps the business alive', () => {
    render(<FinanceReportDashboard initialData={fixture} />)
    expect(screen.getAllByText('How it keeps MyVow alive')).toHaveLength(7)
  })

  it('renders the headline figures from the data, not from placeholders', () => {
    render(<FinanceReportDashboard initialData={fixture} />)

    // Revenue shows as the headline and again as a line in two other cards.
    expect(screen.getAllByText('$50,000.00').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('66.9%').length).toBeGreaterThan(0) // gross margin
    expect(screen.getAllByText('-31.0%').length).toBeGreaterThan(0) // net margin
    expect(screen.getAllByText('-6.3 days').length).toBeGreaterThan(0) // CCC
    expect(screen.getAllByText('16.1 months').length).toBeGreaterThanOrEqual(2) // banner + card
    expect(screen.getAllByText('$297.33').length).toBeGreaterThanOrEqual(2) // LTV headline + line
  })

  it('shows the CAC split that the church-distribution thesis rests on', () => {
    render(<FinanceReportDashboard initialData={fixture} />)

    expect(screen.getByText('118 @ $96.61')).toBeInTheDocument()
    expect(screen.getByText('32 @ $187.50')).toBeInTheDocument()
  })

  it('cites a benchmark cohort and source on every benchmarked metric', () => {
    render(<FinanceReportDashboard initialData={fixture} />)

    // Six of the seven carry a band; Revenue has no meaningful industry
    // benchmark in absolute dollars, so it deliberately shows none.
    expect(screen.getAllByText('AI SaaS benchmark')).toHaveLength(6)
    expect(
      screen.getByText(/ICONIQ 2026 State of AI; Benchmarkit 2026 SaaS Benchmarks/)
    ).toBeInTheDocument()
  })

  it('marks where a metric is behind its benchmark rather than burying it', () => {
    render(<FinanceReportDashboard initialData={fixture} />)

    // LTV:CAC of 2.6x is under the 3:1 floor, and the card has to say so.
    expect(screen.getByText('Behind benchmark')).toBeInTheDocument()
  })

  it('separates measured inputs from operator assumptions', () => {
    render(<FinanceReportDashboard initialData={fixture} />)

    expect(screen.getByText('Read from the database')).toBeInTheDocument()
    expect(screen.getByText('Operator assumptions')).toBeInTheDocument()
    expect(screen.getByText(/Cash on hand — \$250,000\.00/)).toBeInTheDocument()
  })

  it('reports a cash-flow-positive month as such instead of negative runway', () => {
    const profitable: FinanceMetricsResult = {
      ...fixture,
      burnRate: {
        ...fixture.burnRate,
        monthlyCashIn: 72_000,
        netBurnMonthly: -6_512,
        runwayMonths: null,
        burnMultiple: null,
        isProfitable: true,
        runwayStanding: 'strong',
      },
    }
    render(<FinanceReportDashboard initialData={profitable} />)

    expect(screen.getAllByText('Cash-flow positive').length).toBeGreaterThan(0)
    expect(screen.getByText('Unbounded')).toBeInTheDocument()
    expect(screen.getByText('n/a')).toBeInTheDocument()
  })

  it('labels net burn as derived, and says how to measure it, with no readings', () => {
    render(<FinanceReportDashboard initialData={fixture} />)

    expect(screen.getByText('Net burn (derived)')).toBeInTheDocument()
    expect(screen.getByText(/Record two bank readings a week apart/)).toBeInTheDocument()
    // Runway divided an entered estimate, and the card has to say which.
    expect(screen.getByText('Cash on hand (entered)')).toBeInTheDocument()
  })

  it('prefers the measured figure and shows the budget-vs-bank gap', () => {
    const withReadings: FinanceMetricsResult = {
      ...fixture,
      burnRate: {
        ...fixture.burnRate,
        netBurnMonthly: 15_488,
        derivedNetBurnMonthly: 9_000,
        varianceVsMeasuredPercent: -41.9,
        cashOnHandSource: 'snapshot',
        measured: {
          from: { observedOn: '2026-09-30T00:00:00.000Z', cashOnHand: 265_488 },
          to: { observedOn: '2026-10-30T00:00:00.000Z', cashOnHand: 250_000 },
          daysBetween: 30,
          netBurnMonthly: 15_488,
          latestCashOnHand: 250_000,
          snapshotCount: 2,
        },
      },
    }
    render(<FinanceReportDashboard initialData={withReadings} />)

    expect(screen.getByText('Net burn (measured)')).toBeInTheDocument()
    expect(screen.getByText('— derived from inputs')).toBeInTheDocument()
    expect(screen.getByText('Cash on hand (bank reading)')).toBeInTheDocument()
    // A 42% gap is past the 15% threshold, so it must read as a warning.
    expect(screen.getByText(/Budget vs bank: -41\.9%/)).toBeInTheDocument()
    expect(screen.getByText(/a cost line is wrong or missing/)).toBeInTheDocument()
  })

  it('says the costs reconcile when the gap is small', () => {
    const reconciled: FinanceMetricsResult = {
      ...fixture,
      burnRate: {
        ...fixture.burnRate,
        derivedNetBurnMonthly: 15_000,
        varianceVsMeasuredPercent: -3.2,
        cashOnHandSource: 'snapshot',
        measured: {
          from: { observedOn: '2026-09-30T00:00:00.000Z', cashOnHand: 265_488 },
          to: { observedOn: '2026-10-30T00:00:00.000Z', cashOnHand: 250_000 },
          daysBetween: 30,
          netBurnMonthly: 15_488,
          latestCashOnHand: 250_000,
          snapshotCount: 2,
        },
      },
    }
    render(<FinanceReportDashboard initialData={reconciled} />)

    expect(screen.getByText(/track the account closely/)).toBeInTheDocument()
  })

  it('warns loudly when nothing has been entered and defaults are standing in', () => {
    render(<FinanceReportDashboard initialData={{ ...fixture, inputsEntered: false }} />)

    expect(screen.getByText(/These are built-in defaults/)).toBeInTheDocument()
    expect(screen.getByText(/Nobody has entered MyVow's cost inputs/)).toBeInTheDocument()
  })

  it('does not warn about defaults once the inputs are entered', () => {
    render(<FinanceReportDashboard initialData={fixture} />)
    expect(screen.queryByText(/These are built-in defaults/)).toBeNull()
  })

  it('falls back to a message rather than a blank page when the fetch fails', async () => {
    const failing = jest.fn(() => Promise.reject(new Error('offline')))
    const original = global.fetch
    global.fetch = failing as unknown as typeof fetch
    // The component logs the failure; the console noise is the point of the
    // catch, not a test problem.
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {})

    try {
      render(<FinanceReportDashboard />)
      expect(await screen.findByText(/Could not load the finance metrics/)).toBeInTheDocument()
    } finally {
      quiet.mockRestore()
      global.fetch = original
    }
  })
})

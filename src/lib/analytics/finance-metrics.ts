/**
 * The FinanceReport engine: the seven numbers that say whether MyVow survives.
 *
 * `mission-critical-metrics.ts` next door answers "is the product working" --
 * ARPU, churn, escalation, safety precision. This module answers the harder
 * question: does the money work. Revenue, the two margins, what a customer
 * costs, what a customer is worth, how fast the bank account empties, and how
 * long cash is trapped between paying for something and being paid for it.
 *
 * ---------------------------------------------------------------------------
 * MEASURED vs ASSUMED -- read this before quoting any figure
 * ---------------------------------------------------------------------------
 * A finance page that silently mixes a database fact with a founder's guess is
 * worse than no finance page, because the guess inherits the credibility of
 * the fact. So every figure here carries a `basis`:
 *
 *   'measured'    every input came out of the database.
 *   'blended'     some inputs are measured, some are assumptions.
 *   'assumed'     the figure is dominated by operator inputs.
 *
 * What the database genuinely knows: subscription payments, escrow bookings
 * and their frozen platform fee, the processor fee actually charged, shop
 * order lines and their admin fee, course sales, payroll runs, seller payout
 * timings, product inventory, subscription starts and cancellations, church
 * membership (which is how B2B2C acquisition is attributed), AI conversation
 * volume.
 *
 * What it does not know, because MyVow has no general-ledger or accounts-
 * payable table: the cloud bill, the model-inference bill, ad spend, software
 * subscriptions, legal and insurance, and the bank balance. Those are
 * `FINANCE_ASSUMPTIONS` -- one named, commented constant each, edited in a
 * reviewed diff. That is deliberate: a number that moves gross margin by ten
 * points should not be a row an admin can type into a form.
 *
 * ---------------------------------------------------------------------------
 * NET REVENUE, NOT GMV
 * ---------------------------------------------------------------------------
 * MyVow is part subscription business and part marketplace. When a client pays
 * a counselor $200 through escrow, $200 is not MyVow's revenue -- the platform
 * fee is. Counting the gross would inflate revenue and crush the margin on the
 * same transaction, which is how marketplaces end up reporting 12% gross
 * margins and panicking. So:
 *
 *   revenue  = subscriptions + platform take on escrow + admin fee on shop
 *              lines + MyVow's own product sales + platform take on courses
 *   GMV      = reported separately, as scale, never as revenue
 *
 * The counselor's and seller's share is therefore never COGS either. It never
 * entered revenue, so it cannot leave through cost.
 */

import { prisma } from '@/lib/prisma'
import { prismaElevated } from '@/lib/db-elevated'
import { MYVOW_AI_TIERS, type TierId } from '@/lib/pricing'

/* ===========================================================================
   OPERATOR ASSUMPTIONS
   ===========================================================================
   Every value the database cannot know. Each one is a monthly figure in US
   dollars unless its name says otherwise, and each is pro-rated to the
   reporting window by day count.

   When any of these changes in real life, change it here, in a commit, with
   the invoice that justifies it in the message. */

export interface FinanceAssumptions {
  /** Cash in the bank today. The single input runway depends on. */
  cashOnHand: number
  /** Hosting, database, storage, CDN, Key Vault -- the bill to run the app. */
  monthlyInfrastructure: number
  /**
   * Model inference per AI conversation. Multiplied by the measured
   * conversation count, so the inference line moves with real usage even
   * though the unit price is an assumption.
   */
  aiCostPerConversation: number
  /** Seats: email, analytics, error tracking, CI, design tools. */
  monthlyTooling: number
  /** Paid acquisition, content, church-partnership outreach. */
  monthlyMarketingSpend: number
  /** Legal, accounting, insurance, HIPAA/compliance advisory. */
  monthlyProfessionalServices: number
  /**
   * Share of payroll that is sales and marketing work, for the fully loaded
   * CAC. Fully loaded is the only CAC worth comparing to a benchmark: ad
   * spend alone understates acquisition by roughly half.
   */
  payrollSalesMarketingShare: number
  /** Cost of physical goods as a share of their shelf price. */
  physicalGoodsCogsRatio: number
  /**
   * Days MyVow takes to pay a supplier invoice. No accounts-payable table
   * exists, so DPO's supplier leg is this; the payroll and seller-payout legs
   * are measured.
   */
  supplierPaymentTermDays: number
}

export const FINANCE_ASSUMPTIONS: FinanceAssumptions = {
  cashOnHand: 250_000,
  monthlyInfrastructure: 2_400,
  aiCostPerConversation: 0.085,
  monthlyTooling: 1_200,
  monthlyMarketingSpend: 6_000,
  monthlyProfessionalServices: 3_500,
  payrollSalesMarketingShare: 0.3,
  physicalGoodsCogsRatio: 0.42,
  supplierPaymentTermDays: 30,
}

/* ===========================================================================
   INDUSTRY BENCHMARKS -- AI SaaS, 2026
   ===========================================================================
   MyVow is an AI-native subscription product with a services marketplace
   bolted on, sold partly B2B2C through churches. No single published cohort
   matches that, so each band below names the cohort it came from and the
   figure is a reference point, not a target handed down from anywhere.

   Two cautions that matter when these appear on a slide:

   1. The AI gross-margin collapse is real. The classic "SaaS is an 80% gross
      margin business" rule does not survive inference costs. ICONIQ's 2026
      State of AI put average AI-product gross margin near 45% for 2025 and
      projected ~52% for 2026, against 75-85% for traditional software --
      application-layer AI products sit lowest, around 45%. A 60% gross margin
      is a good AI SaaS result and a bad classic-SaaS result. Same number.

   2. Early-stage profitability benchmarks are meaningless as targets. Seed to
      Series A companies routinely run net margins of -100% to -400%. The
      useful question at this stage is burn multiple and runway, not whether
      net margin is positive. */

export type BenchmarkDirection = 'higher-is-better' | 'lower-is-better'

export interface Benchmark {
  /** Weak end of the published range. */
  low: number
  /** The figure most commonly cited as the median. */
  median: number
  /** Strong end: roughly top-quartile. */
  high: number
  unit: '%' | 'x' | 'days' | 'months' | 'USD'
  direction: BenchmarkDirection
  /** Which cohort produced it, so nobody compares MyVow to the wrong one. */
  cohort: string
  source: string
}

export const AI_SAAS_BENCHMARKS = {
  grossProfitMargin: {
    low: 45,
    median: 52,
    high: 75,
    unit: '%',
    direction: 'higher-is-better',
    cohort: 'AI-native SaaS products, 2026 projection (traditional SaaS: 75-85%)',
    source: 'ICONIQ 2026 State of AI; Benchmarkit 2026 SaaS Benchmarks',
  },
  netProfitMargin: {
    low: -40,
    median: -10,
    high: 9,
    unit: '%',
    direction: 'higher-is-better',
    cohort: 'VC-backed SaaS median EBITDA -10%; Series B -25 to -40%; public SaaS ~9%',
    source: 'SaaS Benchmarks 2026; KeyBanc 2025; Software Equity Group SEG Index 2025',
  },
  ltvToCacRatio: {
    low: 3,
    median: 3.2,
    high: 5,
    unit: 'x',
    direction: 'higher-is-better',
    cohort: 'B2B SaaS (n=939); consumer wellness subscription 3:1-6:1',
    source: 'Optifai Pipeline Study 2026; Aleph/Benchmarkit 2025',
  },
  cacPaybackMonths: {
    low: 18,
    median: 16,
    high: 12,
    unit: 'months',
    direction: 'lower-is-better',
    cohort: 'SaaS median ~16 months, top quartile ~12; consumer subscription ~6',
    source: 'CFO Advisors 2026 SaaS Benchmarks; Phil Carter consumer-subscription data',
  },
  burnMultiple: {
    low: 3,
    median: 1.5,
    high: 1,
    unit: 'x',
    direction: 'lower-is-better',
    cohort: 'Venture-backed SaaS; >3x is widely treated as distress',
    source: 'Sacks burn-multiple framework; 2026 SaaS benchmark compilations',
  },
  runwayMonths: {
    low: 12,
    median: 18,
    high: 24,
    unit: 'months',
    direction: 'higher-is-better',
    cohort: 'Seed to Series A; below 18 months at close reads as a flag to investors',
    source: '2026 seed runway guidance; Carta median funded runway 12-15 months',
  },
  cashConversionCycleDays: {
    low: 55,
    median: 40,
    high: 25,
    unit: 'days',
    direction: 'lower-is-better',
    cohort: 'B2B SaaS DSO 30-45 days; card-billed subscription 10-25; SMB SaaS 25-35',
    source: 'DSO benchmark compilations 2026; Basis Report 2025 technology median 52 days',
  },
  monthlyChurnRate: {
    low: 9,
    median: 6,
    high: 3,
    unit: '%',
    direction: 'lower-is-better',
    cohort: 'Consumer subscription months 1-3 paid churn 6-9%/month',
    source: 'Adapty State of In-App Subscriptions 2026; RevenueCat 2026',
  },
} as const satisfies Record<string, Benchmark>

export type BenchmarkKey = keyof typeof AI_SAAS_BENCHMARKS

/** Where a measured figure sits against its published band. */
export type BenchmarkStanding = 'strong' | 'on-benchmark' | 'below-benchmark'

export function standingAgainst(value: number, benchmark: Benchmark): BenchmarkStanding {
  if (benchmark.direction === 'higher-is-better') {
    if (value >= benchmark.high) return 'strong'
    if (value >= benchmark.low) return 'on-benchmark'
    return 'below-benchmark'
  }
  if (value <= benchmark.high) return 'strong'
  if (value <= benchmark.low) return 'on-benchmark'
  return 'below-benchmark'
}

/* ===========================================================================
   RESULT SHAPE
   =========================================================================== */

export type MetricBasis = 'measured' | 'blended' | 'assumed'

export interface RevenueMetric {
  subscriptionRevenue: number
  marketplacePlatformTake: number
  shopAdminFees: number
  ownProductSales: number
  coursePlatformTake: number
  totalRevenue: number
  /** Everything that moved through the platform, MyVow's cut included. */
  grossMerchandiseValue: number
  /** Active paid subscriptions at tier list price. */
  monthlyRecurringRevenue: number
  annualRecurringRevenue: number
  /** Share of revenue that recurs. The number investors actually weigh. */
  recurringShareOfRevenuePercent: number
  refundsAndChargebacks: number
  basis: MetricBasis
}

export interface GrossProfitMetric {
  revenue: number
  processorFees: number
  aiInferenceCost: number
  infrastructureCost: number
  physicalGoodsCost: number
  totalCogs: number
  grossProfit: number
  grossProfitMarginPercent: number
  /** Inference as a share of revenue: the line that decides AI-era margin. */
  inferenceShareOfRevenuePercent: number
  benchmark: Benchmark
  standing: BenchmarkStanding
  basis: MetricBasis
}

export interface NetProfitMetric {
  grossProfit: number
  payrollCost: number
  marketingCost: number
  toolingCost: number
  professionalServicesCost: number
  goodwillPayments: number
  totalOperatingExpenses: number
  netProfit: number
  netProfitMarginPercent: number
  benchmark: Benchmark
  standing: BenchmarkStanding
  basis: MetricBasis
}

export interface CacMetric {
  marketingSpend: number
  salesAndMarketingPayroll: number
  totalAcquisitionSpend: number
  newCustomers: number
  newChurchSourcedCustomers: number
  newDirectCustomers: number
  blendedCac: number
  /** Church-sourced acquisition absorbs no ad spend, only partnership effort. */
  churchSourcedCac: number
  directCac: number
  cacPaybackMonths: number
  paybackBenchmark: Benchmark
  paybackStanding: BenchmarkStanding
  basis: MetricBasis
}

export interface LtvMetric {
  arpuMonthly: number
  grossMarginPercent: number
  monthlyChurnRatePercent: number
  averageCustomerLifetimeMonths: number
  /** Gross-margin-adjusted: contribution, not revenue. */
  lifetimeValue: number
  /** The naive ARPU/churn figure, shown only to expose the gap. */
  unadjustedLifetimeValue: number
  ltvToCacRatio: number
  ratioBenchmark: Benchmark
  ratioStanding: BenchmarkStanding
  churnBenchmark: Benchmark
  churnStanding: BenchmarkStanding
  basis: MetricBasis
}

/** One administrator-entered reading of the bank balance. */
export interface CashSnapshot {
  id: string
  observedOn: Date
  cashOnHandCents: number
  note: string | null
}

/** Burn as the bank account actually moved, rather than as budgeted. */
export interface MeasuredBurn {
  from: { observedOn: string; cashOnHand: number }
  to: { observedOn: string; cashOnHand: number }
  daysBetween: number
  /** Positive is cash leaving: the balance fell. */
  netBurnMonthly: number
  latestCashOnHand: number
  snapshotCount: number
}

export interface BurnRateMetric {
  monthlyCashOut: number
  monthlyCashIn: number
  grossBurnMonthly: number
  /** The figure runway uses: measured when the bank readings allow it. */
  netBurnMonthly: number
  /** Bottom-up from revenue less costs. Always present. */
  derivedNetBurnMonthly: number
  /** Top-down from two bank readings. Null until two exist, a week apart. */
  measured: MeasuredBurn | null
  /**
   * How far the budget is from the bank, as a share of measured burn. The
   * single most useful number here: a large gap means an entered cost is
   * wrong, and every margin on the page inherits that error.
   */
  varianceVsMeasuredPercent: number | null
  /** Which cash figure runway divided, so the page never implies precision. */
  cashOnHandSource: 'snapshot' | 'entered' | 'default'
  cashOnHand: number
  runwayMonths: number | null
  /** Net burn per dollar of new recurring revenue. Efficiency, not size. */
  burnMultiple: number | null
  netNewArr: number
  isProfitable: boolean
  runwayBenchmark: Benchmark
  runwayStanding: BenchmarkStanding
  burnMultipleBenchmark: Benchmark
  burnMultipleStanding: BenchmarkStanding
  basis: MetricBasis
}

export interface CashConversionCycleMetric {
  daysInventoryOutstanding: number
  daysSalesOutstanding: number
  daysPayableOutstanding: number
  cashConversionCycleDays: number
  /** Working capital tied up at the current burn rate. */
  cashTrappedInCycle: number
  inventoryValue: number
  /** Revenue-weighted DSO inputs, for the explainer. */
  dsoComponents: {
    subscriptionDays: number
    escrowHoldDays: number
    shopSettlementDays: number
    courseHoldDays: number
  }
  benchmark: Benchmark
  standing: BenchmarkStanding
  basis: MetricBasis
}

export interface FinanceMetricsResult {
  period: {
    startDate: string
    endDate: string
    days: number
  }
  assumptions: FinanceAssumptions
  /**
   * False when nobody has entered the cost inputs yet and the code defaults
   * are standing in. The page has to say so: a placeholder presented as a
   * finance figure is worse than a blank.
   */
  inputsEntered: boolean
  revenue: RevenueMetric
  grossProfit: GrossProfitMetric
  netProfit: NetProfitMetric
  cac: CacMetric
  ltv: LtvMetric
  burnRate: BurnRateMetric
  cashConversionCycle: CashConversionCycleMetric
}

/* ===========================================================================
   HELPERS
   =========================================================================== */

const MS_PER_DAY = 24 * 60 * 60 * 1000

function round(value: number, places = 2): number {
  if (!Number.isFinite(value)) return 0
  const factor = 10 ** places
  return Math.round(value * factor) / factor
}

/** A ratio that refuses to divide by zero rather than returning Infinity. */
function safeRatio(numerator: number, denominator: number, places = 2): number {
  if (!denominator) return 0
  return round(numerator / denominator, places)
}

function percentOf(part: number, whole: number): number {
  return safeRatio(part * 100, whole)
}

function centsToDollars(cents: number | null | undefined): number {
  return Number(cents ?? 0) / 100
}

/**
 * Tier list prices, parsed from `src/lib/pricing.ts` rather than restated.
 * MRR has to move when pricing moves, and a second copy of "$19.99" here is
 * exactly how the two drift apart.
 */
export function monthlyTierPrices(): Record<TierId, number> {
  const prices = { FREE: 0, STANDER: 0, MIRACLE: 0 } as Record<TierId, number>
  for (const tier of MYVOW_AI_TIERS) {
    const parsed = Number(tier.price.replace(/[^0-9.]/g, ''))
    prices[tier.id] = Number.isFinite(parsed) ? parsed : 0
  }
  return prices
}

/** Mean whole days between two timestamps across a set of rows. */
function meanDaysBetween(
  rows: Array<{ from: Date | null; to: Date | null }>,
  fallbackDays: number
): number {
  const spans = rows
    .filter((row): row is { from: Date; to: Date } => Boolean(row.from && row.to))
    .map((row) => (row.to.getTime() - row.from.getTime()) / MS_PER_DAY)
    .filter((days) => days >= 0)

  if (spans.length === 0) return fallbackDays
  return round(spans.reduce((sum, d) => sum + d, 0) / spans.length, 1)
}

/** Pro-rate a monthly assumption onto the reporting window. */
function prorate(monthlyAmount: number, windowDays: number): number {
  return round((monthlyAmount * windowDays) / 30.4375, 2)
}

/**
 * Burn measured from the bank, not from the budget.
 *
 * Needs two readings at least a week apart. Closer than that and ordinary
 * timing -- one payroll run, one Stripe payout landing a day early --
 * dominates the difference and annualises into a burn rate that is pure noise.
 * Returning null is the honest answer there, and the page then shows the
 * derived figure alone and says why.
 *
 * Pure, and exported, so the rule above is testable without a database.
 */
export function measureBurnFromSnapshots(snapshots: CashSnapshot[]): MeasuredBurn | null {
  if (snapshots.length < 2) return null

  const ordered = [...snapshots].sort((a, b) => a.observedOn.getTime() - b.observedOn.getTime())
  const first = ordered[0]
  const last = ordered[ordered.length - 1]

  const daysBetween = (last.observedOn.getTime() - first.observedOn.getTime()) / MS_PER_DAY
  if (daysBetween < 7) return null

  const dropDollars = (first.cashOnHandCents - last.cashOnHandCents) / 100

  return {
    from: {
      observedOn: first.observedOn.toISOString(),
      cashOnHand: first.cashOnHandCents / 100,
    },
    to: {
      observedOn: last.observedOn.toISOString(),
      cashOnHand: last.cashOnHandCents / 100,
    },
    daysBetween: round(daysBetween, 1),
    netBurnMonthly: round((dropDollars / daysBetween) * 30.4375),
    latestCashOnHand: last.cashOnHandCents / 100,
    snapshotCount: ordered.length,
  }
}

/** Scale a window figure up to a monthly rate, for burn and runway. */
function toMonthly(windowAmount: number, windowDays: number): number {
  if (windowDays <= 0) return 0
  return round((windowAmount / windowDays) * 30.4375, 2)
}

/* ===========================================================================
   THE ENGINE
   =========================================================================== */

/**
 * The caller loads the entered inputs and bank readings and passes them in --
 * `loadFinanceInputs` and `loadCashSnapshots` in `finance-inputs.ts`. This
 * module deliberately does not import that one: it imports this one for
 * `FinanceAssumptions` and `CashSnapshot`, and a second edge would make the
 * pair circular. Passing them in also keeps every figure here reproducible
 * from its arguments, which is what makes the engine testable at all.
 */
export async function calculateFinanceMetrics(params?: {
  startDate?: Date
  endDate?: Date
  assumptions?: Partial<FinanceAssumptions>
  /** Bank readings for the window, plus the last one before it. */
  cashSnapshots?: CashSnapshot[]
  /** False when the code defaults are standing in for entered inputs. */
  inputsEntered?: boolean
}): Promise<FinanceMetricsResult> {
  const endDate = params?.endDate ?? new Date()
  const startDate = params?.startDate ?? new Date(endDate.getTime() - 30 * MS_PER_DAY)
  const windowDays = Math.max(round((endDate.getTime() - startDate.getTime()) / MS_PER_DAY, 2), 1)

  const assumptions: FinanceAssumptions = { ...FINANCE_ASSUMPTIONS, ...params?.assumptions }

  const inWindow = { gte: startDate, lte: endDate }

  const [
    subscriptionPayments,
    refundedPayments,
    escrowReleased,
    escrowSettledRows,
    shopOrderLines,
    ownProductLines,
    shopOrders,
    courseSales,
    courseSaleRows,
    payrollRuns,
    payrollPaidRows,
    goodwillPayments,
    sellerPayoutRows,
    physicalInventory,
    aiConversationCount,
    activeSubscriptionTiers,
    newSubscriptions,
    canceledSubscriptions,
    activePaidSubscribers,
  ] = await Promise.all([
    // --- Revenue -----------------------------------------------------------
    prisma.covenantPayment.aggregate({
      where: { status: 'COMPLETED', createdAt: inWindow },
      _sum: { amount: true },
    }),
    prisma.covenantPayment.aggregate({
      where: { status: 'REFUNDED', updatedAt: inWindow },
      _sum: { amount: true },
    }),
    // Platform take and the processor fee MyVow actually bore on escrow.
    prisma.escrowTransaction.aggregate({
      where: { status: 'RELEASED', releasedAt: inWindow },
      _sum: {
        platformTakeCents: true,
        grossAmountSourceCents: true,
        processorFeeCents: true,
        counselorProcessorFeeCents: true,
      },
    }),
    // Hold duration: booked to released. This is the marketplace's DSO leg.
    prisma.escrowTransaction.findMany({
      where: { status: 'RELEASED', releasedAt: inWindow },
      select: { createdAt: true, releasedAt: true },
      take: 500,
    }),
    // Shop: MyVow's admin fee on every line, whoever sold it.
    prisma.orderItem.aggregate({
      where: { order: { paymentStatus: 'PAID', createdAt: inWindow } },
      _sum: { adminFeeCents: true, unitPriceCents: true, refundedCents: true },
    }),
    // MyVow's own goods: NULL seller means the platform keeps the price.
    prisma.orderItem.aggregate({
      where: {
        sellerUserId: null,
        order: { paymentStatus: 'PAID', createdAt: inWindow },
      },
      _sum: { unitPriceCents: true },
    }),
    // Order to delivery: the shop's DSO leg, and the only stream with inventory.
    prisma.order.findMany({
      where: { paymentStatus: 'PAID', createdAt: inWindow },
      select: { createdAt: true, deliveredDate: true, processingFeeCents: true },
      take: 500,
    }),
    prisma.coachCourseSale.aggregate({
      where: { paidAt: inWindow, refundedAt: null },
      _sum: { platformTakeCents: true, grossCents: true, processorFeeCents: true },
    }),
    prisma.coachCourseSale.findMany({
      where: { paidAt: inWindow, refundedAt: null },
      select: { paidAt: true, transferredAt: true },
      take: 500,
    }),

    // --- Operating expenses ------------------------------------------------
    // Payroll earned in the window, by period rather than payment date: an
    // unpaid run is still an expense, and leaving it out would flatter the
    // margin in exactly the month cash got tight.
    prisma.payrollRecord.aggregate({
      where: {
        status: { in: ['APPROVED', 'PROCESSED', 'PAID'] },
        periodEnd: inWindow,
      },
      _sum: { grossSalary: true },
    }),
    // Period end to payment date: payroll's DPO leg.
    prisma.payrollRecord.findMany({
      where: { status: 'PAID', paymentDate: inWindow },
      select: { periodEnd: true, paymentDate: true },
      take: 500,
    }),
    prisma.platformGoodwillPayment.aggregate({
      where: { approvedAt: inWindow },
      _sum: { amountCents: true },
    }),
    // Queued to paid: the seller-payout DPO leg.
    prisma.shopPayout.findMany({
      where: { status: 'PAID', paidAt: inWindow },
      select: { queuedAt: true, paidAt: true },
      take: 500,
    }),

    // --- Working capital and usage ----------------------------------------
    prisma.product.findMany({
      where: { isPhysical: true, sellerUserId: null, inventory: { gt: 0 } },
      select: { inventory: true, price: true },
    }),
    prismaElevated.aiConversation.count({ where: { createdAt: inWindow } }),

    // --- Subscriber counts -------------------------------------------------
    prismaElevated.covenantSubscription.groupBy({
      by: ['tier'],
      where: { status: 'ACTIVE' },
      _count: { id: true },
    }),
    prismaElevated.covenantSubscription.findMany({
      where: { createdAt: inWindow, tier: { in: ['STANDER', 'MIRACLE'] } },
      select: { userId: true },
    }),
    prismaElevated.covenantSubscription.count({
      where: { status: 'CANCELED', updatedAt: inWindow },
    }),
    prismaElevated.covenantSubscription.count({
      where: { status: 'ACTIVE', tier: { in: ['STANDER', 'MIRACLE'] } },
    }),
  ])

  // Church attribution for the CAC split. A new paid subscriber who belongs to
  // a church came through a partnership, not through ad spend -- that is the
  // whole B2B2C thesis, so it has to be counted from real memberships rather
  // than assumed as a flat percentage.
  const newSubscriberIds = Array.from(new Set(newSubscriptions.map((s) => s.userId)))
  const churchSourcedCount =
    newSubscriberIds.length === 0
      ? 0
      : await prisma.churchMembership.count({
          where: { userId: { in: newSubscriberIds }, status: 'ACTIVE' },
        })

  /* -------------------------------------------------------------------------
     1. REVENUE
     formula: subscriptions + marketplace take + shop admin fees
              + own product sales + course take
     ------------------------------------------------------------------------- */
  const subscriptionRevenue = Number(subscriptionPayments._sum.amount ?? 0)
  const marketplacePlatformTake = centsToDollars(escrowReleased._sum.platformTakeCents)
  const shopAdminFees = centsToDollars(shopOrderLines._sum.adminFeeCents)
  const ownProductSales = centsToDollars(ownProductLines._sum.unitPriceCents)
  const coursePlatformTake = centsToDollars(courseSales._sum.platformTakeCents)

  const totalRevenue = round(
    subscriptionRevenue +
      marketplacePlatformTake +
      shopAdminFees +
      ownProductSales +
      coursePlatformTake
  )

  const grossMerchandiseValue = round(
    subscriptionRevenue +
      centsToDollars(escrowReleased._sum.grossAmountSourceCents) +
      centsToDollars(shopOrderLines._sum.unitPriceCents) +
      centsToDollars(courseSales._sum.grossCents)
  )

  const tierPrices = monthlyTierPrices()
  const monthlyRecurringRevenue = round(
    activeSubscriptionTiers.reduce((sum, row) => {
      const price = tierPrices[row.tier as TierId] ?? 0
      return sum + price * row._count.id
    }, 0)
  )

  const refundsAndChargebacks = round(
    Number(refundedPayments._sum.amount ?? 0) + centsToDollars(shopOrderLines._sum.refundedCents)
  )

  const revenue: RevenueMetric = {
    subscriptionRevenue: round(subscriptionRevenue),
    marketplacePlatformTake: round(marketplacePlatformTake),
    shopAdminFees: round(shopAdminFees),
    ownProductSales: round(ownProductSales),
    coursePlatformTake: round(coursePlatformTake),
    totalRevenue,
    grossMerchandiseValue,
    monthlyRecurringRevenue,
    annualRecurringRevenue: round(monthlyRecurringRevenue * 12),
    recurringShareOfRevenuePercent: percentOf(subscriptionRevenue, totalRevenue),
    refundsAndChargebacks,
    basis: 'measured',
  }

  /* -------------------------------------------------------------------------
     2. GROSS PROFIT MARGIN
     formula: (revenue - COGS) / revenue x 100
     COGS = processor fees borne by MyVow + inference + infrastructure
            + cost of physical goods sold
     ------------------------------------------------------------------------- */
  const escrowProcessorFeeBorne =
    centsToDollars(escrowReleased._sum.processorFeeCents) -
    centsToDollars(escrowReleased._sum.counselorProcessorFeeCents)
  const shopProcessorFees = shopOrders.reduce(
    (sum, order) => sum + centsToDollars(order.processingFeeCents),
    0
  )
  const courseProcessorFees = centsToDollars(courseSales._sum.processorFeeCents)
  const processorFees = round(
    Math.max(escrowProcessorFeeBorne, 0) + shopProcessorFees + courseProcessorFees
  )

  const aiInferenceCost = round(aiConversationCount * assumptions.aiCostPerConversation)
  const infrastructureCost = prorate(assumptions.monthlyInfrastructure, windowDays)
  const physicalGoodsCost = round(ownProductSales * assumptions.physicalGoodsCogsRatio)

  const totalCogs = round(
    processorFees + aiInferenceCost + infrastructureCost + physicalGoodsCost
  )
  const grossProfitValue = round(totalRevenue - totalCogs)
  const grossProfitMarginPercent = percentOf(grossProfitValue, totalRevenue)

  const grossProfit: GrossProfitMetric = {
    revenue: totalRevenue,
    processorFees,
    aiInferenceCost,
    infrastructureCost,
    physicalGoodsCost,
    totalCogs,
    grossProfit: grossProfitValue,
    grossProfitMarginPercent,
    inferenceShareOfRevenuePercent: percentOf(aiInferenceCost, totalRevenue),
    benchmark: AI_SAAS_BENCHMARKS.grossProfitMargin,
    standing: standingAgainst(grossProfitMarginPercent, AI_SAAS_BENCHMARKS.grossProfitMargin),
    basis: 'blended',
  }

  /* -------------------------------------------------------------------------
     3. NET PROFIT MARGIN
     formula: (gross profit - operating expenses) / revenue x 100
     ------------------------------------------------------------------------- */
  const payrollCost = round(Number(payrollRuns._sum.grossSalary ?? 0))
  const marketingCost = prorate(assumptions.monthlyMarketingSpend, windowDays)
  const toolingCost = prorate(assumptions.monthlyTooling, windowDays)
  const professionalServicesCost = prorate(assumptions.monthlyProfessionalServices, windowDays)
  const goodwillCost = centsToDollars(goodwillPayments._sum.amountCents)

  const totalOperatingExpenses = round(
    payrollCost + marketingCost + toolingCost + professionalServicesCost + goodwillCost
  )
  const netProfitValue = round(grossProfitValue - totalOperatingExpenses)
  const netProfitMarginPercent = percentOf(netProfitValue, totalRevenue)

  const netProfit: NetProfitMetric = {
    grossProfit: grossProfitValue,
    payrollCost,
    marketingCost,
    toolingCost,
    professionalServicesCost,
    goodwillPayments: round(goodwillCost),
    totalOperatingExpenses,
    netProfit: netProfitValue,
    netProfitMarginPercent,
    benchmark: AI_SAAS_BENCHMARKS.netProfitMargin,
    standing: standingAgainst(netProfitMarginPercent, AI_SAAS_BENCHMARKS.netProfitMargin),
    basis: 'blended',
  }

  /* -------------------------------------------------------------------------
     4. CAC
     formula: (marketing spend + sales & marketing payroll) / new customers
     ------------------------------------------------------------------------- */
  const salesAndMarketingPayroll = round(payrollCost * assumptions.payrollSalesMarketingShare)
  const totalAcquisitionSpend = round(marketingCost + salesAndMarketingPayroll)

  const newCustomers = newSubscriberIds.length
  const newChurchSourced = Math.min(churchSourcedCount, newCustomers)
  const newDirect = Math.max(newCustomers - newChurchSourced, 0)

  const blendedCac = safeRatio(totalAcquisitionSpend, newCustomers)
  // Paid acquisition buys direct signups; church-sourced ones arrive through
  // partnership work, which is payroll. Splitting the spend the same way the
  // work splits is what makes the two figures comparable.
  const churchSourcedCac = safeRatio(salesAndMarketingPayroll, newChurchSourced)
  const directCac = safeRatio(marketingCost, newDirect)

  const blendedArpu = safeRatio(totalRevenue, Math.max(activePaidSubscribers, 1))
  const monthlyArpu = toMonthly(blendedArpu, windowDays)
  const grossMarginRatio = grossProfitMarginPercent / 100
  const monthlyContributionPerCustomer = round(monthlyArpu * grossMarginRatio)
  const cacPaybackMonths = safeRatio(blendedCac, monthlyContributionPerCustomer, 1)

  const cac: CacMetric = {
    marketingSpend: marketingCost,
    salesAndMarketingPayroll,
    totalAcquisitionSpend,
    newCustomers,
    newChurchSourcedCustomers: newChurchSourced,
    newDirectCustomers: newDirect,
    blendedCac,
    churchSourcedCac,
    directCac,
    cacPaybackMonths,
    paybackBenchmark: AI_SAAS_BENCHMARKS.cacPaybackMonths,
    paybackStanding: standingAgainst(cacPaybackMonths, AI_SAAS_BENCHMARKS.cacPaybackMonths),
    basis: 'blended',
  }

  /* -------------------------------------------------------------------------
     5. CUSTOMER LIFETIME VALUE
     formula: (ARPU x gross margin %) / monthly churn rate
     ------------------------------------------------------------------------- */
  const monthlyChurnRatePercent = round(
    (canceledSubscriptions / Math.max(activePaidSubscribers, 1)) *
      100 *
      (30.4375 / windowDays)
  )
  // A floor on churn, not optimism: at zero measured churn the formula divides
  // by zero and reports an infinite LTV, which is how decks end up claiming
  // a 400x ratio. 0.5%/month is the floor the best consumer subscriptions hit.
  const churnForLtv = Math.max(monthlyChurnRatePercent / 100, 0.005)
  const averageCustomerLifetimeMonths = round(1 / churnForLtv, 1)

  const lifetimeValue = round((monthlyArpu * grossMarginRatio) / churnForLtv)
  const unadjustedLifetimeValue = round(monthlyArpu / churnForLtv)
  const ltvToCacRatio = safeRatio(lifetimeValue, blendedCac, 1)

  const ltv: LtvMetric = {
    arpuMonthly: monthlyArpu,
    grossMarginPercent: grossProfitMarginPercent,
    monthlyChurnRatePercent,
    averageCustomerLifetimeMonths,
    lifetimeValue,
    unadjustedLifetimeValue,
    ltvToCacRatio,
    ratioBenchmark: AI_SAAS_BENCHMARKS.ltvToCacRatio,
    ratioStanding: standingAgainst(ltvToCacRatio, AI_SAAS_BENCHMARKS.ltvToCacRatio),
    churnBenchmark: AI_SAAS_BENCHMARKS.monthlyChurnRate,
    churnStanding: standingAgainst(monthlyChurnRatePercent, AI_SAAS_BENCHMARKS.monthlyChurnRate),
    basis: 'blended',
  }

  /* -------------------------------------------------------------------------
     6. BURN RATE
     gross burn = all cash out per month
     net burn   = cash out - cash in
     runway     = cash on hand / net burn
     ------------------------------------------------------------------------- */
  const windowCashOut = round(totalCogs + totalOperatingExpenses)
  const grossBurnMonthly = toMonthly(windowCashOut, windowDays)
  const monthlyCashIn = toMonthly(totalRevenue, windowDays)
  const derivedNetBurnMonthly = round(grossBurnMonthly - monthlyCashIn)

  // Measured beats derived wherever it exists. The derived figure is only as
  // good as the entered costs, and a cost nobody remembered to enter does not
  // show up as a gap -- it shows up as a healthier burn rate, which is the
  // dangerous direction to be wrong in. Two bank readings cannot omit
  // anything.
  const measured = measureBurnFromSnapshots(params?.cashSnapshots ?? [])
  const netBurnMonthly = measured ? measured.netBurnMonthly : derivedNetBurnMonthly

  const varianceVsMeasuredPercent =
    measured && measured.netBurnMonthly !== 0
      ? round(
          ((derivedNetBurnMonthly - measured.netBurnMonthly) /
            Math.abs(measured.netBurnMonthly)) *
            100,
          1
        )
      : null

  // An observed balance supersedes an entered one, and an entered one
  // supersedes the code default. Runway is the figure people act on, so the
  // page has to be able to say which of the three it divided.
  const cashOnHandSource: 'snapshot' | 'entered' | 'default' = measured
    ? 'snapshot'
    : params?.inputsEntered
      ? 'entered'
      : 'default'
  const cashOnHand = measured ? measured.latestCashOnHand : assumptions.cashOnHand

  const isProfitable = netBurnMonthly <= 0
  const runwayMonths = isProfitable ? null : round(cashOnHand / netBurnMonthly, 1)

  // Net new ARR from the window's subscription movement, annualised. Burn
  // multiple is net burn per dollar of new recurring revenue -- the question
  // "what did this burn actually buy".
  const netNewSubscribers = newCustomers - canceledSubscriptions
  const netNewArr = round(netNewSubscribers * monthlyArpu * 12)
  const burnMultiple =
    isProfitable || netNewArr <= 0
      ? null
      : round((netBurnMonthly * 12) / netNewArr, 2)

  const runwayForStanding = runwayMonths ?? AI_SAAS_BENCHMARKS.runwayMonths.high
  const burnMultipleForStanding = burnMultiple ?? AI_SAAS_BENCHMARKS.burnMultiple.high

  const burnRate: BurnRateMetric = {
    monthlyCashOut: grossBurnMonthly,
    monthlyCashIn,
    grossBurnMonthly,
    netBurnMonthly,
    derivedNetBurnMonthly,
    measured,
    varianceVsMeasuredPercent,
    cashOnHandSource,
    cashOnHand,
    runwayMonths,
    burnMultiple,
    netNewArr,
    isProfitable,
    runwayBenchmark: AI_SAAS_BENCHMARKS.runwayMonths,
    runwayStanding: standingAgainst(runwayForStanding, AI_SAAS_BENCHMARKS.runwayMonths),
    burnMultipleBenchmark: AI_SAAS_BENCHMARKS.burnMultiple,
    burnMultipleStanding: standingAgainst(
      burnMultipleForStanding,
      AI_SAAS_BENCHMARKS.burnMultiple
    ),
    basis: 'blended',
  }

  /* -------------------------------------------------------------------------
     7. CASH CONVERSION CYCLE
     formula: DIO + DSO - DPO     (shorter is better; negative is excellent)
     ------------------------------------------------------------------------- */
  const inventoryValue = round(
    physicalInventory.reduce((sum, p) => sum + p.inventory * Number(p.price), 0)
  )
  const goodsCogsPerDay = physicalGoodsCost / windowDays
  const daysInventoryOutstanding = goodsCogsPerDay > 0 ? round(inventoryValue / goodsCogsPerDay, 1) : 0

  // Card-billed subscriptions settle same-day, so their DSO leg is 0 and it
  // drags the weighted average down -- correctly. Each other stream's leg is
  // measured from its own timestamps.
  const escrowHoldDays = meanDaysBetween(
    escrowSettledRows.map((r) => ({ from: r.createdAt, to: r.releasedAt })),
    0
  )
  const shopSettlementDays = meanDaysBetween(
    shopOrders.map((o) => ({ from: o.createdAt, to: o.deliveredDate })),
    0
  )
  const courseHoldDays = meanDaysBetween(
    courseSaleRows.map((r) => ({ from: r.paidAt, to: r.transferredAt })),
    0
  )

  const dsoWeights: Array<[number, number]> = [
    [subscriptionRevenue, 0],
    [marketplacePlatformTake, escrowHoldDays],
    [shopAdminFees + ownProductSales, shopSettlementDays],
    [coursePlatformTake, courseHoldDays],
  ]
  const dsoWeightTotal = dsoWeights.reduce((sum, [weight]) => sum + weight, 0)
  const daysSalesOutstanding =
    dsoWeightTotal > 0
      ? round(
          dsoWeights.reduce((sum, [weight, days]) => sum + weight * days, 0) / dsoWeightTotal,
          1
        )
      : 0

  const payrollDpoDays = meanDaysBetween(
    payrollPaidRows.map((r) => ({ from: r.periodEnd, to: r.paymentDate })),
    0
  )
  const sellerPayoutDpoDays = meanDaysBetween(
    sellerPayoutRows.map((r) => ({ from: r.queuedAt, to: r.paidAt })),
    0
  )
  // Weighted by what each obligation actually costs: payroll dominates, so a
  // fortnightly payroll cycle should dominate DPO.
  const supplierCost = infrastructureCost + toolingCost + professionalServicesCost
  const dpoWeights: Array<[number, number]> = [
    [payrollCost, payrollDpoDays],
    [marketplacePlatformTake, sellerPayoutDpoDays],
    [supplierCost, assumptions.supplierPaymentTermDays],
  ]
  const dpoWeightTotal = dpoWeights.reduce((sum, [weight]) => sum + weight, 0)
  const daysPayableOutstanding =
    dpoWeightTotal > 0
      ? round(
          dpoWeights.reduce((sum, [weight, days]) => sum + weight * days, 0) / dpoWeightTotal,
          1
        )
      : 0

  const cashConversionCycleDays = round(
    daysInventoryOutstanding + daysSalesOutstanding - daysPayableOutstanding,
    1
  )
  const cashTrappedInCycle = round((grossBurnMonthly / 30.4375) * Math.max(cashConversionCycleDays, 0))

  const cashConversionCycle: CashConversionCycleMetric = {
    daysInventoryOutstanding,
    daysSalesOutstanding,
    daysPayableOutstanding,
    cashConversionCycleDays,
    cashTrappedInCycle,
    inventoryValue,
    dsoComponents: {
      subscriptionDays: 0,
      escrowHoldDays,
      shopSettlementDays,
      courseHoldDays,
    },
    benchmark: AI_SAAS_BENCHMARKS.cashConversionCycleDays,
    standing: standingAgainst(
      cashConversionCycleDays,
      AI_SAAS_BENCHMARKS.cashConversionCycleDays
    ),
    basis: 'blended',
  }

  return {
    period: {
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      days: windowDays,
    },
    assumptions,
    inputsEntered: params?.inputsEntered ?? false,
    revenue,
    grossProfit,
    netProfit,
    cac,
    ltv,
    burnRate,
    cashConversionCycle,
  }
}

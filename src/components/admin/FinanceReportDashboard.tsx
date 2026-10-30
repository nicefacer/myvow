'use client'

import { useCallback, useEffect, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Activity,
  AlertTriangle,
  BadgeDollarSign,
  CheckCircle2,
  Flame,
  Info,
  PiggyBank,
  RefreshCw,
  Repeat,
  Scale,
  Timer,
  TrendingDown,
  TrendingUp,
  UserPlus,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import type {
  Benchmark,
  BenchmarkStanding,
  FinanceMetricsResult,
  MetricBasis,
} from '@/lib/analytics/finance-metrics'

type Period = '30d' | '90d' | '12m'

const PERIOD_LABEL: Record<Period, string> = {
  '30d': '30 days',
  '90d': '90 days',
  '12m': '12 months',
}

/* ---------------------------------------------------------------------------
   Small presentational pieces
   --------------------------------------------------------------------------- */

const STANDING_STYLE: Record<
  BenchmarkStanding,
  { label: string; badge: 'success' | 'secondary' | 'destructive'; bar: string }
> = {
  strong: { label: 'Ahead of benchmark', badge: 'success', bar: 'bg-emerald-500' },
  'on-benchmark': { label: 'Within benchmark', badge: 'secondary', bar: 'bg-amber-500' },
  'below-benchmark': { label: 'Behind benchmark', badge: 'destructive', bar: 'bg-red-500' },
}

/** Which cash figure runway divided, so the card never implies precision. */
const CASH_SOURCE_LABEL: Record<'snapshot' | 'entered' | 'default', string> = {
  snapshot: 'bank reading',
  entered: 'entered',
  default: 'built-in default',
}

const BASIS_NOTE: Record<MetricBasis, string> = {
  measured: 'Every input read from the database.',
  blended: 'Measured revenue and payroll; cost assumptions from finance-metrics.ts.',
  assumed: 'Driven by operator assumptions, not platform data.',
}

function StandingBadge({ standing }: { standing: BenchmarkStanding }) {
  const style = STANDING_STYLE[standing]
  return (
    <Badge variant={style.badge} className="text-[10px] uppercase tracking-wide">
      {style.label}
    </Badge>
  )
}

function BenchmarkBar({
  value,
  benchmark,
}: {
  value: number
  benchmark: Benchmark
}) {
  // The bar spans the published band, with a little headroom either side so a
  // figure outside the band still has somewhere to sit.
  const lo = Math.min(benchmark.low, benchmark.high)
  const hi = Math.max(benchmark.low, benchmark.high)
  const pad = (hi - lo) * 0.35 || 1
  const min = Math.min(lo - pad, value)
  const max = Math.max(hi + pad, value)
  const place = (n: number) => `${Math.min(Math.max(((n - min) / (max - min)) * 100, 0), 100)}%`

  return (
    <div className="space-y-1.5">
      <div className="relative h-2 rounded-full bg-gray-100">
        <div
          className="absolute h-2 rounded-full bg-gray-300/80"
          style={{ left: place(lo), width: `calc(${place(hi)} - ${place(lo)})` }}
        />
        <div
          className="absolute -top-0.5 h-3 w-1 rounded-full bg-gray-500"
          style={{ left: place(benchmark.median) }}
          title={`Industry median ${benchmark.median}${benchmark.unit}`}
        />
        <div
          className="absolute -top-1 h-4 w-4 -translate-x-1/2 rounded-full border-2 border-white bg-plum-800 shadow"
          style={{ left: place(value) }}
          title={`MyVow ${value}${benchmark.unit}`}
        />
      </div>
      <div className="flex justify-between text-[10px] text-gray-400">
        <span>
          {benchmark.low}
          {benchmark.unit}
        </span>
        <span className="text-gray-500">
          median {benchmark.median}
          {benchmark.unit}
        </span>
        <span>
          {benchmark.high}
          {benchmark.unit}
        </span>
      </div>
    </div>
  )
}

function Line({
  label,
  value,
  muted,
  strong,
}: {
  label: string
  value: string
  muted?: boolean
  strong?: boolean
}) {
  return (
    <div
      className={`flex items-baseline justify-between gap-3 ${
        strong ? 'border-t pt-1.5 font-semibold text-gray-900' : ''
      }`}
    >
      <span className={muted ? 'text-gray-400' : 'text-gray-500'}>{label}</span>
      <span className={`tabular-nums ${muted ? 'text-gray-400' : 'text-gray-700'}`}>{value}</span>
    </div>
  )
}

interface MetricCardProps {
  icon: LucideIcon
  name: string
  acronym?: string
  headline: string
  headlineTone?: 'neutral' | 'good' | 'bad'
  formula: string
  definition: string
  whyItKeepsUsAlive: string
  basis: MetricBasis
  benchmark?: Benchmark
  benchmarkValue?: number
  standing?: BenchmarkStanding
  children?: React.ReactNode
}

function MetricCard({
  icon: Icon,
  name,
  acronym,
  headline,
  headlineTone = 'neutral',
  formula,
  definition,
  whyItKeepsUsAlive,
  basis,
  benchmark,
  benchmarkValue,
  standing,
  children,
}: MetricCardProps) {
  const toneClass =
    headlineTone === 'good'
      ? 'text-emerald-700'
      : headlineTone === 'bad'
        ? 'text-red-700'
        : 'text-gray-900'

  return (
    <Card className="flex flex-col border-t-4 border-t-plum-800 shadow-sm transition-shadow hover:shadow-md">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-gray-700">
              <Icon className="h-4 w-4 shrink-0 text-plum-800" />
              <span className="truncate">{name}</span>
              {acronym ? (
                <span className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-gray-500">
                  {acronym}
                </span>
              ) : null}
            </CardTitle>
            <p className={`mt-2 text-3xl font-bold tabular-nums ${toneClass}`}>{headline}</p>
          </div>
          {standing ? <StandingBadge standing={standing} /> : null}
        </div>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-4 text-xs">
        {children ? <div className="space-y-1.5">{children}</div> : null}

        {benchmark && benchmarkValue !== undefined ? (
          <div className="space-y-2 rounded-lg border bg-gray-50/70 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              AI SaaS benchmark
            </p>
            <BenchmarkBar value={benchmarkValue} benchmark={benchmark} />
            <p className="text-[11px] leading-relaxed text-gray-500">{benchmark.cohort}</p>
            <p className="text-[10px] italic text-gray-400">Source: {benchmark.source}</p>
          </div>
        ) : null}

        <div className="space-y-2.5 border-t pt-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">
              Formula
            </p>
            <code className="mt-1 block rounded bg-plum-50 px-2 py-1.5 font-mono text-[11px] leading-relaxed text-plum-900">
              {formula}
            </code>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">
              What it means
            </p>
            <p className="mt-1 leading-relaxed text-gray-600">{definition}</p>
          </div>
          <div className="rounded-lg border border-leaf-200 bg-leaf-50/60 p-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-leaf-700">
              How it keeps MyVow alive
            </p>
            <p className="mt-1 leading-relaxed text-gray-700">{whyItKeepsUsAlive}</p>
          </div>
          <p className="flex items-start gap-1.5 text-[10px] leading-relaxed text-gray-400">
            <Info className="mt-0.5 h-3 w-3 shrink-0" />
            {BASIS_NOTE[basis]}
          </p>
        </div>
      </CardContent>
    </Card>
  )
}

/* ---------------------------------------------------------------------------
   The report
   --------------------------------------------------------------------------- */

export function FinanceReportDashboard({
  initialData,
}: {
  initialData?: FinanceMetricsResult
}) {
  const [data, setData] = useState<FinanceMetricsResult | null>(initialData ?? null)
  const [period, setPeriod] = useState<Period>('30d')
  const [loading, setLoading] = useState(!initialData)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (selected: Period) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/admin/metrics/finance?period=${selected}`)
      if (!res.ok) throw new Error(`Request failed with ${res.status}`)
      setData(await res.json())
    } catch (err) {
      console.error('[FinanceReport] failed to load metrics', err)
      setError('Could not load the finance metrics. Try again.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // The server already rendered 30d; only refetch when the admin changes it.
    if (period === '30d' && initialData) return
    void load(period)
  }, [period, initialData, load])

  if (loading && !data) {
    return (
      <div className="grid animate-pulse grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 7 }).map((_, i) => (
          <Card key={i} className="h-80 bg-gray-100/60" />
        ))}
      </div>
    )
  }

  if (!data) {
    return (
      <div className="rounded-xl border border-dashed bg-white p-8 text-center text-sm text-gray-500">
        {error ?? 'Unable to load the finance report at this time.'}
      </div>
    )
  }

  const { revenue, grossProfit, netProfit, cac, ltv, burnRate, cashConversionCycle } = data
  const money = (n: number) => formatCurrency(n)
  const pct = (n: number) => `${n.toFixed(1)}%`

  return (
    <div className="space-y-6">
      {/* Control strip */}
      <div className="flex flex-col gap-4 rounded-xl border bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-500" />
            <h2 className="text-lg font-bold tracking-tight text-gray-900">
              Unit economics &amp; cash position
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-gray-500">
            Seven figures, each against its 2026 AI SaaS benchmark. Reporting window:{' '}
            {new Date(data.period.startDate).toLocaleDateString()} –{' '}
            {new Date(data.period.endDate).toLocaleDateString()} ({data.period.days} days).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border bg-gray-50 p-1">
            {(['30d', '90d', '12m'] as const).map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  period === p
                    ? 'bg-white text-gray-900 shadow-sm'
                    : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                {PERIOD_LABEL[p]}
              </button>
            ))}
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-gray-400 hover:text-gray-600"
            onClick={() => void load(period)}
            title="Refresh"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* Nothing has been entered yet: say so before any figure is read. */}
      {!data.inputsEntered ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>These are built-in defaults.</strong> Nobody has entered MyVow&apos;s
            cost inputs or bank balance yet, so both margins, the burn rate and the runway
            below are placeholders. Enter them in the form under this report.
          </span>
        </div>
      ) : null}

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      ) : null}

      {/* Survival banner: the two numbers that decide whether there is a next year */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
            Runway
          </p>
          <p
            className={`mt-1 text-2xl font-bold tabular-nums ${
              burnRate.isProfitable
                ? 'text-emerald-700'
                : (burnRate.runwayMonths ?? 0) < 12
                  ? 'text-red-700'
                  : 'text-gray-900'
            }`}
          >
            {burnRate.isProfitable
              ? 'Cash-flow positive'
              : `${burnRate.runwayMonths?.toFixed(1) ?? '—'} months`}
          </p>
          <p className="mt-1 text-xs text-gray-500">
            {money(burnRate.cashOnHand)} on hand at {money(burnRate.netBurnMonthly)}/mo net burn
          </p>
        </div>
        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
            LTV : CAC
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-gray-900">
            {ltv.ltvToCacRatio.toFixed(1)}x
          </p>
          <p className="mt-1 text-xs text-gray-500">
            {money(ltv.lifetimeValue)} earned per {money(cac.blendedCac)} spent
          </p>
        </div>
        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
            Annual recurring revenue
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-gray-900">
            {money(revenue.annualRecurringRevenue)}
          </p>
          <p className="mt-1 text-xs text-gray-500">
            {money(revenue.monthlyRecurringRevenue)} MRR ·{' '}
            {revenue.recurringShareOfRevenuePercent.toFixed(0)}% of revenue recurs
          </p>
        </div>
      </div>

      {/* The seven metrics */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
        {/* 1. Revenue */}
        <MetricCard
          icon={BadgeDollarSign}
          name="Revenue"
          headline={money(revenue.totalRevenue)}
          formula="Revenue = subscriptions + marketplace platform take + shop admin fees + own product sales + course platform take"
          definition="Net revenue MyVow actually earns in the window — not gross merchandise value. When a member pays a counselor $200 through escrow, only MyVow's platform fee is revenue; the counselor's share was never ours."
          whyItKeepsUsAlive="Revenue is the only input that is not a cost. Every other number here is a ratio with revenue underneath it, so a reporting error here silently corrupts all six. Recurring share matters more than the total: subscription dollars arrive again next month without being re-sold, which is what turns a ministry into a going concern."
          basis={revenue.basis}
        >
          <Line label="Subscriptions" value={money(revenue.subscriptionRevenue)} />
          <Line label="Marketplace platform take" value={money(revenue.marketplacePlatformTake)} />
          <Line label="Shop admin fees" value={money(revenue.shopAdminFees)} />
          <Line label="Own product sales" value={money(revenue.ownProductSales)} />
          <Line label="Course platform take" value={money(revenue.coursePlatformTake)} />
          <Line label="Net revenue" value={money(revenue.totalRevenue)} strong />
          <Line label="Gross merchandise value" value={money(revenue.grossMerchandiseValue)} muted />
          <Line label="Refunds & chargebacks" value={money(revenue.refundsAndChargebacks)} muted />
        </MetricCard>

        {/* 2. Gross profit margin */}
        <MetricCard
          icon={TrendingUp}
          name="Gross Profit Margin"
          headline={pct(grossProfit.grossProfitMarginPercent)}
          headlineTone={grossProfit.standing === 'below-benchmark' ? 'bad' : 'neutral'}
          formula="Gross Profit Margin = (Revenue − COGS) ÷ Revenue × 100"
          definition="What is left of every revenue dollar after the cost of delivering the service: model inference, hosting, payment-processor fees, and the cost of any physical goods sold. Salaries and ad spend are not COGS — they sit below this line."
          whyItKeepsUsAlive="This is the ceiling on everything MyVow can ever afford. At a 60% gross margin, every dollar of revenue funds 60 cents of salaries, safety review and growth. Inference cost is the AI-era trap: the classic 80% SaaS margin does not survive it, so each unlimited-messaging tier has to be priced against its own token bill or growth makes the hole deeper."
          basis={grossProfit.basis}
          benchmark={grossProfit.benchmark}
          benchmarkValue={grossProfit.grossProfitMarginPercent}
          standing={grossProfit.standing}
        >
          <Line label="Revenue" value={money(grossProfit.revenue)} />
          <Line label="AI inference" value={`(${money(grossProfit.aiInferenceCost)})`} />
          <Line label="Infrastructure" value={`(${money(grossProfit.infrastructureCost)})`} />
          <Line label="Processor fees" value={`(${money(grossProfit.processorFees)})`} />
          <Line label="Physical goods" value={`(${money(grossProfit.physicalGoodsCost)})`} />
          <Line label="Gross profit" value={money(grossProfit.grossProfit)} strong />
          <Line
            label="Inference as % of revenue"
            value={pct(grossProfit.inferenceShareOfRevenuePercent)}
            muted
          />
        </MetricCard>

        {/* 3. Net profit margin */}
        <MetricCard
          icon={netProfit.netProfit >= 0 ? TrendingUp : TrendingDown}
          name="Net Profit Margin"
          headline={pct(netProfit.netProfitMarginPercent)}
          headlineTone={netProfit.netProfit >= 0 ? 'good' : 'bad'}
          formula="Net Profit Margin = (Gross Profit − Operating Expenses) ÷ Revenue × 100"
          definition="What survives after everything: delivery costs, payroll, marketing, tooling, professional services and goodwill payments. The bottom line, as a share of revenue."
          whyItKeepsUsAlive="Negative net margin is normal and expected at this stage — seed-to-Series-A companies routinely run −100% to −400%. What matters is the trend and the distance to breakeven, because a positive net margin is the moment MyVow stops needing anyone's permission to keep operating. Until then this number tells you exactly how much outside capital each month of ministry consumes."
          basis={netProfit.basis}
          benchmark={netProfit.benchmark}
          benchmarkValue={netProfit.netProfitMarginPercent}
          standing={netProfit.standing}
        >
          <Line label="Gross profit" value={money(netProfit.grossProfit)} />
          <Line label="Payroll" value={`(${money(netProfit.payrollCost)})`} />
          <Line label="Marketing" value={`(${money(netProfit.marketingCost)})`} />
          <Line label="Tooling" value={`(${money(netProfit.toolingCost)})`} />
          <Line
            label="Professional services"
            value={`(${money(netProfit.professionalServicesCost)})`}
          />
          <Line label="Goodwill payments" value={`(${money(netProfit.goodwillPayments)})`} />
          <Line label="Net profit" value={money(netProfit.netProfit)} strong />
        </MetricCard>

        {/* 4. CAC */}
        <MetricCard
          icon={UserPlus}
          name="Customer Acquisition Cost"
          acronym="CAC"
          headline={money(cac.blendedCac)}
          formula="CAC = (Marketing spend + Sales & marketing payroll) ÷ New customers acquired"
          definition="The fully loaded cost of winning one paying member. Fully loaded means payroll counts, not just ad spend: ad spend alone typically understates true CAC by 30–60%, which is how a channel looks profitable right up until it bankrupts you."
          whyItKeepsUsAlive="CAC decides whether growth is an engine or a leak. MyVow's whole B2B2C thesis lives in the split below: a member who arrives through a church partnership costs partnership effort, not ad spend, so every church onboarded lowers blended CAC and compounds. If direct CAC drifts above the church-sourced figure for long, the answer is more churches, not more ads."
          basis={cac.basis}
          benchmark={cac.paybackBenchmark}
          benchmarkValue={cac.cacPaybackMonths}
          standing={cac.paybackStanding}
        >
          <Line label="Marketing spend" value={money(cac.marketingSpend)} />
          <Line label="Sales & marketing payroll" value={money(cac.salesAndMarketingPayroll)} />
          <Line label="New paying customers" value={String(cac.newCustomers)} />
          <Line
            label="— church-sourced"
            value={`${cac.newChurchSourcedCustomers} @ ${money(cac.churchSourcedCac)}`}
            muted
          />
          <Line
            label="— direct"
            value={`${cac.newDirectCustomers} @ ${money(cac.directCac)}`}
            muted
          />
          <Line label="Blended CAC" value={money(cac.blendedCac)} strong />
          <Line
            label="CAC payback"
            value={`${cac.cacPaybackMonths.toFixed(1)} months`}
            muted
          />
        </MetricCard>

        {/* 5. LTV */}
        <MetricCard
          icon={Repeat}
          name="Customer Lifetime Value"
          acronym="LTV"
          headline={money(ltv.lifetimeValue)}
          formula="LTV = (ARPU × Gross Margin %) ÷ Monthly churn rate"
          definition="The gross-margin-adjusted contribution one member delivers across their whole relationship with MyVow. Margin-adjusted on purpose: revenue you spend on serving that member was never yours to keep."
          whyItKeepsUsAlive="LTV sets the budget. It is the most you can rationally spend to acquire a member and still come out ahead, so it is the ceiling on CAC and the number that makes paid growth safe or reckless. Because churn sits in the denominator, retention work compounds here harder than any price rise: halving churn doubles LTV, and the restoration outcome that keeps a marriage together is the same work that keeps the subscription."
          basis={ltv.basis}
          benchmark={ltv.ratioBenchmark}
          benchmarkValue={ltv.ltvToCacRatio}
          standing={ltv.ratioStanding}
        >
          <Line label="Monthly ARPU" value={money(ltv.arpuMonthly)} />
          <Line label="Gross margin applied" value={pct(ltv.grossMarginPercent)} />
          <Line label="Monthly churn" value={pct(ltv.monthlyChurnRatePercent)} />
          <Line
            label="Average lifetime"
            value={`${ltv.averageCustomerLifetimeMonths.toFixed(1)} months`}
          />
          <Line label="LTV (margin-adjusted)" value={money(ltv.lifetimeValue)} strong />
          <Line label="LTV (revenue only)" value={money(ltv.unadjustedLifetimeValue)} muted />
          <Line label="LTV : CAC" value={`${ltv.ltvToCacRatio.toFixed(1)}x`} muted />
        </MetricCard>

        {/* 6. Burn rate */}
        <MetricCard
          icon={Flame}
          name="Burn Rate"
          headline={
            burnRate.isProfitable
              ? 'Cash-flow positive'
              : `${money(burnRate.netBurnMonthly)}/mo`
          }
          headlineTone={burnRate.isProfitable ? 'good' : 'neutral'}
          formula="Derived: Net burn = Monthly cash out − Monthly cash in · Measured: Net burn = (Cash at start − Cash at end) ÷ Days × 30.44 · Runway = Cash on hand ÷ Net burn"
          definition="How fast the bank balance falls each month, and therefore how many months of operation remain. Reported two ways: derived from the entered costs, and measured from the movement between two bank readings. Measured wins where it exists, because it cannot omit a cost nobody entered."
          whyItKeepsUsAlive="This is the only metric with a literal deadline attached. Runway is the number of months MyVow can keep serving members before it must raise, cut, or close — and fundraising takes three to six months, so the decision point arrives long before zero. Burn multiple answers the question investors actually ask: not how much you burned, but what each burned dollar bought in new recurring revenue."
          basis={burnRate.basis}
          benchmark={burnRate.runwayBenchmark}
          benchmarkValue={burnRate.runwayMonths ?? burnRate.runwayBenchmark.high}
          standing={burnRate.runwayStanding}
        >
          <Line label="Monthly cash in" value={money(burnRate.monthlyCashIn)} />
          <Line label="Gross burn" value={money(burnRate.grossBurnMonthly)} />
          <Line
            label={burnRate.measured ? 'Net burn (measured)' : 'Net burn (derived)'}
            value={money(burnRate.netBurnMonthly)}
            strong
          />
          {burnRate.measured ? (
            <Line
              label="— derived from inputs"
              value={money(burnRate.derivedNetBurnMonthly)}
              muted
            />
          ) : null}
          <Line
            label={`Cash on hand (${CASH_SOURCE_LABEL[burnRate.cashOnHandSource]})`}
            value={money(burnRate.cashOnHand)}
          />
          <Line
            label="Runway"
            value={
              burnRate.isProfitable
                ? 'Unbounded'
                : `${burnRate.runwayMonths?.toFixed(1) ?? '—'} months`
            }
          />
          <Line label="Net new ARR" value={money(burnRate.netNewArr)} muted />
          <Line
            label="Burn multiple"
            value={burnRate.burnMultiple === null ? 'n/a' : `${burnRate.burnMultiple.toFixed(2)}x`}
            muted
          />
          {burnRate.measured ? (
            <div
              className={`mt-2 rounded-lg border p-2.5 text-[11px] leading-relaxed ${
                Math.abs(burnRate.varianceVsMeasuredPercent ?? 0) > 15
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900'
              }`}
            >
              <p className="font-semibold">
                Budget vs bank:{' '}
                {burnRate.varianceVsMeasuredPercent === null
                  ? 'n/a'
                  : `${burnRate.varianceVsMeasuredPercent > 0 ? '+' : ''}${burnRate.varianceVsMeasuredPercent.toFixed(1)}%`}
              </p>
              <p className="mt-0.5">
                {Math.abs(burnRate.varianceVsMeasuredPercent ?? 0) > 15
                  ? 'The entered costs disagree with the account by more than 15%, so a cost line is wrong or missing — and both margins inherit that error.'
                  : 'The entered costs track the account closely, so the margins above rest on figures that reconcile.'}
              </p>
            </div>
          ) : (
            <div className="mt-2 rounded-lg border bg-gray-50 p-2.5 text-[11px] leading-relaxed text-gray-600">
              Burn is derived from the entered costs. Record two bank readings a week apart
              to measure it from the account instead, and to see whether those costs are
              right.
            </div>
          )}
        </MetricCard>

        {/* 7. CCC */}
        <MetricCard
          icon={Timer}
          name="Cash Conversion Cycle"
          acronym="CCC"
          headline={`${cashConversionCycle.cashConversionCycleDays.toFixed(1)} days`}
          headlineTone={cashConversionCycle.cashConversionCycleDays <= 0 ? 'good' : 'neutral'}
          formula="CCC = DIO + DSO − DPO  (shorter is better; negative is excellent)"
          definition="How many days cash is tied up between paying for something and being paid for it. DIO is days inventory sits, DSO is days to collect, DPO is days MyVow takes to pay out. A negative cycle means the platform is paid before it pays."
          whyItKeepsUsAlive="A short cycle is free working capital — it is funding growth out of the float instead of out of a round, and it directly extends the runway above. Card-billed subscriptions settle same-day, so they pull the cycle toward zero, while escrow holds and physical stock push it out. Every day shaved off releases roughly one day of burn back into the bank, which is why shortening this is cheaper than raising it."
          basis={cashConversionCycle.basis}
          benchmark={cashConversionCycle.benchmark}
          benchmarkValue={cashConversionCycle.cashConversionCycleDays}
          standing={cashConversionCycle.standing}
        >
          <Line
            label="DIO — inventory"
            value={`${cashConversionCycle.daysInventoryOutstanding.toFixed(1)} days`}
          />
          <Line
            label="DSO — collection"
            value={`${cashConversionCycle.daysSalesOutstanding.toFixed(1)} days`}
          />
          <Line
            label="DPO — payment"
            value={`(${cashConversionCycle.daysPayableOutstanding.toFixed(1)} days)`}
          />
          <Line
            label="Cash conversion cycle"
            value={`${cashConversionCycle.cashConversionCycleDays.toFixed(1)} days`}
            strong
          />
          <Line label="Inventory on hand" value={money(cashConversionCycle.inventoryValue)} muted />
          <Line
            label="Cash trapped in cycle"
            value={money(cashConversionCycle.cashTrappedInCycle)}
            muted
          />
          <Line
            label="Escrow hold"
            value={`${cashConversionCycle.dsoComponents.escrowHoldDays.toFixed(1)} days`}
            muted
          />
        </MetricCard>

        {/* How the seven connect */}
        <Card className="border-t-4 border-t-leaf-500 shadow-sm md:col-span-2 xl:col-span-1">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-gray-700">
              <Scale className="h-4 w-4 text-leaf-600" />
              How the seven hold each other up
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs leading-relaxed text-gray-600">
            <p>
              <strong className="text-gray-900">Revenue</strong> sets the scale.{' '}
              <strong className="text-gray-900">Gross margin</strong> decides how much of it MyVow
              keeps to spend, and so caps what can be afforded at all.
            </p>
            <p>
              <strong className="text-gray-900">LTV</strong> is gross margin multiplied by how long
              members stay, which makes it the honest budget for{' '}
              <strong className="text-gray-900">CAC</strong>. Spend under LTV and growth funds
              itself; spend over it and every new member deepens the loss.
            </p>
            <p>
              Whatever that gap leaves, minus payroll, is{' '}
              <strong className="text-gray-900">net margin</strong> — and net margin below zero is{' '}
              <strong className="text-gray-900">burn rate</strong> wearing different clothes.
            </p>
            <p>
              <strong className="text-gray-900">CCC</strong> is the timing layer underneath all of
              it: the same annual profit with cash arriving thirty days sooner is thirty days of
              burn you never had to raise.
            </p>
            <div className="rounded-lg border bg-gray-50 p-2.5 text-[11px]">
              <p className="font-semibold text-gray-700">The two that end the story</p>
              <p className="mt-1">
                Runway and LTV:CAC. One says how long there is to fix things, the other whether
                fixing them is possible at the current price. Everything else is diagnosis.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Assumptions, stated in the open */}
        <Card className="border-t-4 border-t-amber-400 shadow-sm md:col-span-2">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-gray-700">
              <Activity className="h-4 w-4 text-amber-500" />
              What is measured and what is assumed
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 text-xs text-gray-600 sm:grid-cols-2">
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 font-semibold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Read from the database
              </p>
              <ul className="ml-1 space-y-1 text-gray-600">
                <li>• Subscription payments, refunds and active tiers</li>
                <li>• Escrow bookings, frozen platform fee, processor fee charged</li>
                <li>• Shop order lines, admin fees, course sales</li>
                <li>• Payroll runs and their payment dates</li>
                <li>• Seller payout timings and product inventory</li>
                <li>• Subscription starts, cancellations, church membership</li>
                <li>• AI conversation volume</li>
              </ul>
            </div>
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 font-semibold text-amber-700">
                <PiggyBank className="h-3.5 w-3.5" />
                Operator assumptions
              </p>
              <ul className="ml-1 space-y-1 text-gray-600">
                <li>• Cash on hand — {money(data.assumptions.cashOnHand)}</li>
                <li>
                  • Infrastructure — {money(data.assumptions.monthlyInfrastructure)}/mo
                </li>
                <li>
                  • Inference — {money(data.assumptions.aiCostPerConversation)} per conversation
                </li>
                <li>• Tooling — {money(data.assumptions.monthlyTooling)}/mo</li>
                <li>• Marketing — {money(data.assumptions.monthlyMarketingSpend)}/mo</li>
                <li>
                  • Professional services — {money(data.assumptions.monthlyProfessionalServices)}/mo
                </li>
                <li>
                  • Sales share of payroll —{' '}
                  {(data.assumptions.payrollSalesMarketingShare * 100).toFixed(0)}%
                </li>
                <li>
                  • Physical goods cost ratio —{' '}
                  {(data.assumptions.physicalGoodsCogsRatio * 100).toFixed(0)}%
                </li>
              </ul>
              <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] leading-relaxed text-amber-900">
                MyVow has no general-ledger or accounts-payable table, so these are entered in the
                form below this report. Saving inserts a new version rather than editing the current
                one, so a report printed last month stays reproducible, and every change is recorded
                in the audit log.{' '}
                {data.inputsEntered
                  ? 'The figures above are the entered version.'
                  : 'Nothing has been entered yet, so the built-in defaults are standing in.'}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

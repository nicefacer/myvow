import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { AlertTriangle, BookOpenCheck, Landmark } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import {
  calculateFinanceMetrics,
  measureBurnFromSnapshots,
} from '@/lib/analytics/finance-metrics'
import {
  assumptionsToDraft,
  loadCashSnapshots,
  loadFinanceInputs,
} from '@/lib/analytics/finance-inputs'
import { FinanceReportDashboard } from '@/components/admin/FinanceReportDashboard'
import { FinanceInputsForm } from '@/components/admin/FinanceInputsForm'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'FinanceReport | Admin | MyVow',
  description:
    'Revenue, gross and net margin, CAC, LTV, burn rate and cash conversion cycle, each against its 2026 AI SaaS benchmark.',
}

/**
 * FinanceReport -- the survival page.
 *
 * `/admin/mission-critical` reports whether the product is working. This one
 * reports whether the business is. The two are deliberately separate surfaces:
 * mixing safety precision in with burn rate produces a page nobody reads
 * before a board meeting.
 *
 * Administrators only, by the `/admin` floor in src/middleware.ts and the
 * admin shell in src/app/admin/layout.tsx. It is absent from the admin-page
 * registry on purpose -- it is a money surface, and the registry's own
 * comment explains why those are never assignable to staff or ambassadors.
 */
export default async function FinanceReportPage() {
  const endDate = new Date()
  const startDate = new Date(endDate.getTime() - 30 * 24 * 60 * 60 * 1000)

  // The engine takes its assumptions as arguments rather than reading them
  // itself, so that it stays pure enough to test and cannot cycle with the
  // loader. Everything it needs is gathered here.
  const [inputs, windowSnapshots, recentSnapshots, history] = await Promise.all([
    loadFinanceInputs(),
    loadCashSnapshots({ startDate, endDate }),
    prisma.cashPositionSnapshot.findMany({
      orderBy: { observedOn: 'desc' },
      take: 24,
      select: { id: true, observedOn: true, cashOnHandCents: true, note: true },
    }),
    prisma.financeInputSet.findMany({
      orderBy: { effectiveFrom: 'desc' },
      take: 20,
      select: { id: true, effectiveFrom: true, retiredAt: true, note: true },
    }),
  ])

  const initialMetrics = await calculateFinanceMetrics({
    startDate,
    endDate,
    assumptions: inputs.assumptions,
    inputsEntered: inputs.source !== null,
    cashSnapshots: windowSnapshots,
  })

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <div className="flex flex-col gap-4 border-b pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-bold tracking-tight text-gray-900">
            <Landmark className="h-7 w-7 text-plum-800" />
            FinanceReport
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-500">
            The seven numbers that decide whether MyVow is still operating in twelve months —
            revenue, gross and net profit margin, CAC, customer lifetime value, burn rate and the
            cash conversion cycle — each with its formula, what it actually means, and where it
            sits against 2026 AI SaaS benchmarks.
          </p>
        </div>
      </div>

      <FinanceReportDashboard initialData={initialMetrics} />

      {/* Where the burn rate inputs are entered */}
      <section className="space-y-4 pt-2">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-gray-900">
            Entering the inputs
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-gray-500">
            Revenue, payroll, escrow fees, payout timings, inventory and churn are read
            from the platform. These are the figures it cannot see: what each month costs,
            and what the bank holds. Burn rate is reported both ways — derived from these
            costs, and measured from the bank readings — because the gap between them is
            what says an assumption has drifted.
          </p>
        </div>

        <FinanceInputsForm
          current={assumptionsToDraft(inputs.assumptions)}
          usingDefaults={inputs.source === null}
          effectiveFrom={inputs.source?.effectiveFrom.toISOString() ?? null}
          history={history.map((row) => ({
            id: row.id,
            effectiveFrom: row.effectiveFrom.toISOString(),
            retiredAt: row.retiredAt?.toISOString() ?? null,
            note: row.note,
          }))}
          snapshots={recentSnapshots.map((row) => ({
            id: row.id,
            observedOn: row.observedOn.toISOString(),
            cashOnHand: row.cashOnHandCents / 100,
            note: row.note,
          }))}
          measured={measureBurnFromSnapshots(recentSnapshots)}
        />
      </section>

      {/* Reading the benchmarks honestly */}
      <div className="grid gap-6 pt-2 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base font-semibold text-gray-900">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              Two traps in the benchmark numbers
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm leading-relaxed text-gray-600">
            <p>
              <strong className="text-gray-900">The 80% gross margin rule is dead for AI.</strong>{' '}
              Classic SaaS ran 75–85% because serving one more user cost almost nothing. Inference
              breaks that: ICONIQ&apos;s 2026 State of AI puts average AI-product gross margin near
              45% for 2025 and ~52% projected for 2026, with application-layer products lowest at
              around 45%. Usage-priced products come in at a 62% median against 76–84% for
              subscription pricing. A 60% gross margin is a <em>good</em> AI SaaS result. Comparing
              MyVow to the old 80% figure would read as failure when it is not.
            </p>
            <p>
              <strong className="text-gray-900">
                Profitability benchmarks are not targets at this stage.
              </strong>{' '}
              Seed to Series A companies routinely run net margins of −100% to −400%; Series B
              medians sit at −25% to −40%. Public SaaS only crossed into positive net income
              around 2025. Judging MyVow against a public-company net margin today would force
              exactly the wrong decisions. Runway and burn multiple are the honest tests until
              breakeven is in sight.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base font-semibold text-gray-900">
              <BookOpenCheck className="h-4 w-4 text-plum-800" />
              Why MyVow does not match any single cohort
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm leading-relaxed text-gray-600">
            <p>
              MyVow is three businesses sharing a balance sheet: an AI subscription, a counseling
              marketplace that takes a platform fee, and a shop with physical stock. The published
              cohorts each cover one of those. So the benchmark on every card names the cohort it
              came from, and the comparison is a reference point rather than a verdict.
            </p>
            <p>
              Where the cohorts disagree, the card shows the band rather than one number. CAC
              payback is the clearest example: published medians run from roughly 7 to 28 months
              depending on segment and method, so a single figure there would be false precision.
            </p>
            <p>
              No published 2026 CAC or churn benchmark exists for faith or marriage-restoration
              apps. The consumer-wellness and lifestyle-subscription figures used here are the
              closest available proxies, and MyVow&apos;s own cohort data should replace them as
              soon as there are enough months of it.
            </p>
            <div className="rounded-lg border bg-gray-50 p-3 text-xs">
              <p className="font-semibold text-gray-700">Sources</p>
              <p className="mt-1 text-gray-600">
                ICONIQ 2026 State of AI · Benchmarkit 2026 SaaS Benchmarks · Aleph/Benchmarkit 2025
                · Optifai Pipeline Study 2026 (n=939) · KeyBanc 2025 · Software Equity Group SEG
                Index 2025 · Adapty State of In-App Subscriptions 2026 · RevenueCat State of
                Subscription Apps 2026 · CFO Advisors 2026 SaaS Benchmarks
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

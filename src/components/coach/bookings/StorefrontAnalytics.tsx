import Link from 'next/link'
import {
  searchAnalytics,
  performanceAnalytics,
  checkoutAnalytics,
  errorAnalytics,
  SEARCH_PERIODS,
  type SearchPeriod,
  type Rank,
} from '@/lib/coach-storefront/analytics'
import { suggestionsView } from '@/lib/coach-storefront/suggestions'
import { SuggestButton } from './SuggestButton'
import { coachBoostState } from '@/lib/coach-storefront/boost'
import { PLACEMENT_LABEL } from '@/lib/pricing/boost-pricing'
import { CoachBoostActions } from '@/components/coach/boost/CoachBoostActions'

/**
 * My Bookings sections 2-5 (spec 6): searches, gigs performance, checkout and
 * errors, for one coach. Server component; every number comes from her own
 * rows. A panel with nothing to show says what it measures and that counting
 * has started -- never a sample figure, and never a blank.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

const PERIOD_LABEL: Record<SearchPeriod, string> = { hour: 'By hour', day: 'By day', month: 'By month', year: 'By year' }
const PERIOD_SPAN: Record<SearchPeriod, string> = {
  hour: 'the last 24 hours',
  day: 'the last 30 days',
  month: 'the last 12 months',
  year: 'the last 5 years',
}

function Panel({ id, title, measures, children }: { id: string; title: string; measures: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
      <div>
        <h2 id={id} className="text-lg font-semibold text-slate-900">
          {title}
        </h2>
        <p className="text-sm text-slate-500">{measures}</p>
      </div>
      {children}
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-slate-50 px-4 py-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-xl font-semibold text-slate-900 tabular-nums">{value}</p>
    </div>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-500">{children}</p>
}

function rankText(rank: Rank): string {
  return rank ? `${rank.position} of ${rank.of}` : 'Not enough data to rank yet'
}

/** "cta:book-now" -> "Book now", "product:couples-intensive" -> "Product: couples-intensive". */
function readable(key: string): string {
  const [prefix, ...rest] = key.split(':')
  const tail = rest.join(':')
  if (prefix === 'cta') return tail.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase())
  if (prefix === 'product') return `Product: ${tail}`
  if (key === 'storefront') return 'Your storefront page'
  return key
}

const STAGE_LABEL: Record<string, string> = {
  'contact-details': 'Asked to add contact details',
  'clinical-gate': 'Stopped at the privacy notice or agreement step',
  'payment-provider': 'Payment page could not open',
  'payment-page': 'Left the payment page',
}

function bucketLabel(d: Date, period: SearchPeriod): string {
  switch (period) {
    case 'hour':
      return d.toLocaleString('en', { hour: 'numeric', day: 'numeric', month: 'short', timeZone: 'UTC' }) + ' UTC'
    case 'day':
      return d.toLocaleDateString('en', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    case 'month':
      return d.toLocaleDateString('en', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    case 'year':
      return String(d.getUTCFullYear())
  }
}

function CountList({ rows, empty }: { rows: { target: string; count: number }[]; empty: string }) {
  if (rows.length === 0) return <Empty>{empty}</Empty>
  return (
    <ol className="divide-y divide-slate-100 rounded-xl border border-slate-100">
      {rows.map((r) => (
        <li key={r.target} className="flex items-center justify-between px-4 py-2 text-sm">
          <span className="text-slate-700 truncate">{readable(r.target)}</span>
          <span className="font-semibold tabular-nums text-slate-900">{r.count}</span>
        </li>
      ))}
    </ol>
  )
}

const AREA_LABEL: Record<string, string> = {
  searches: 'Searches',
  storefront: 'Storefront',
  services: 'Services',
  checkout: 'Checkout',
  errors: 'Errors',
}

export async function StorefrontAnalytics({
  profileId,
  userId,
  period,
}: {
  profileId: string
  userId: string
  period: SearchPeriod
}) {
  const [search, perf, checkout, errors, advice, boost] = await Promise.all([
    searchAnalytics(profileId, period),
    performanceAnalytics(profileId),
    checkoutAnalytics(profileId),
    errorAnalytics(profileId),
    suggestionsView(profileId, userId),
    coachBoostState(profileId),
  ])
  const active = search.buckets.filter((b) => b.impressions > 0 || b.clicks > 0).reverse()

  return (
    <div className="space-y-6">
      <Panel
        id="searches-heading"
        title="Searches"
        measures="How often your storefront appeared in the Meet your coach directory, where it was placed, and how often it was opened from there."
      >
        <nav aria-label="Period" className="flex flex-wrap gap-2">
          {SEARCH_PERIODS.map((p) => (
            <Link
              key={p}
              href={`/coach/provider-dashboard/bookings?period=${p}`}
              aria-current={p === period ? 'page' : undefined}
              className={`rounded-full px-3 py-1 text-sm ${
                p === period ? 'bg-mv-plum text-white' : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {PERIOD_LABEL[p]}
            </Link>
          ))}
        </nav>
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label={`Impressions, ${PERIOD_SPAN[period]}`} value={search.totals.impressions} />
          <Stat label="Opened from the directory" value={search.totals.clicks} />
          <Stat label="Average position" value={search.totals.avgPosition ?? '--'} />
        </div>
        {active.length === 0 ? (
          <Empty>No directory appearances in {PERIOD_SPAN[period]}. Counting has started, so they will show here as visitors browse.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th className="py-2 pr-4 font-medium">Period</th>
                  <th className="py-2 pr-4 font-medium text-right">Impressions</th>
                  <th className="py-2 pr-4 font-medium text-right">Opened</th>
                  <th className="py-2 font-medium text-right">Avg. position</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {active.map((b) => (
                  <tr key={b.start.toISOString()}>
                    <td className="py-2 pr-4 text-slate-700">{bucketLabel(b.start, period)}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{b.impressions}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{b.clicks}</td>
                    <td className="py-2 text-right tabular-nums">{b.avgPosition ?? '--'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel
        id="performance-heading"
        title="Gigs performance"
        measures={`Your orders, how you rank by directory opens over the last ${perf.windowDays} days, and what visitors did on your storefront.`}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Orders" value={perf.orders.total} />
          <Stat label="In progress" value={perf.orders.inProgress} />
          <Stat label="Completed" value={perf.orders.completed} />
          <Stat label="Refunded" value={perf.orders.refunded} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Stat label="Rank overall" value={rankText(perf.overallRank)} />
          <Stat
            label={perf.category ? `Rank in ${perf.category}` : 'Rank in your category'}
            value={perf.category ? rankText(perf.categoryRank) : 'Add a specialty to be ranked in it'}
          />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-700">What was clicked</h3>
            <CountList rows={perf.clicked} empty="No button or link clicks yet. Counting has started." />
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-700">Pages visited, most first</h3>
            <CountList rows={perf.pages} empty="No visits yet. Counting has started." />
          </div>
        </div>
      </Panel>

      <Panel
        id="checkout-heading"
        title="Checkout"
        measures={`What happened when buyers tried to pay over the last ${checkout.windowDays} days, and where they stopped.`}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Reached payment" value={checkout.started} />
          <Stat label="Paid" value={checkout.succeeded} />
          <Stat label="Left the payment page" value={checkout.abandoned} />
          <Stat label="Stopped before paying" value={checkout.failed} />
        </div>
        {checkout.stoppedAt.length === 0 ? (
          <Empty>No checkouts have stopped short yet. Counting has started.</Empty>
        ) : (
          <ol className="divide-y divide-slate-100 rounded-xl border border-slate-100">
            {checkout.stoppedAt.map((s) => (
              <li key={s.stage} className="flex items-center justify-between px-4 py-2 text-sm">
                <span className="text-slate-700">{STAGE_LABEL[s.stage] ?? s.stage}</span>
                <span className="font-semibold tabular-nums text-slate-900">{s.count}</span>
              </li>
            ))}
          </ol>
        )}
      </Panel>

      <Panel
        id="errors-heading"
        title="Errors"
        measures={`Pages on your storefront that visitors asked for but that do not exist, over the last ${errors.windowDays} days -- usually an old or mistyped link.`}
      >
        {errors.missing.length === 0 ? (
          <Empty>No missing pages requested. Counting has started.</Empty>
        ) : (
          <ol className="divide-y divide-slate-100 rounded-xl border border-slate-100">
            {errors.missing.map((m) => (
              <li key={m.target} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                <span className="text-slate-700 truncate">{readable(m.target)}</span>
                <span className="shrink-0 text-xs text-slate-500">
                  {m.count} time{m.count === 1 ? '' : 's'}
                  {m.lastSeen ? `, last ${m.lastSeen.toLocaleDateString('en', { day: 'numeric', month: 'short' })}` : ''}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Panel>

      <Panel
        id="improvement-heading"
        title="Improvement"
        measures="Suggested changes to your storefront, worked out by AI from your own numbers above -- never from another coach's."
      >
        {advice.state === 'withheld' ? (
          <Empty>
            Suggestions start once your storefront has had {advice.floor} recorded events in the last 30 days (it has had{' '}
            {advice.events}). Advice from too little activity would be guesswork.
          </Empty>
        ) : (
          <div className="space-y-3">
            {advice.state === 'ready' ? (
              <>
                <ol className="space-y-2">
                  {advice.suggestions.map((s, i) => (
                    <li key={i} className="rounded-xl border border-slate-100 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-mv-plum/80">
                        {AREA_LABEL[s.area] ?? s.area}
                      </p>
                      <p className="font-medium text-slate-900">{s.title}</p>
                      <p className="text-sm text-slate-600">{s.detail}</p>
                    </li>
                  ))}
                </ol>
                <p className="text-xs text-slate-500">
                  Suggested {advice.generatedAt.toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })}.
                  These are suggestions, not instructions: you know your practice best.
                </p>
              </>
            ) : (
              <Empty>No suggestions yet. Ask for some when you are ready.</Empty>
            )}
            <SuggestButton label={advice.state === 'ready' ? 'Suggest again' : 'Suggest improvements'} />
          </div>
        )}
      </Panel>

      <Panel
        id="boost-heading"
        title="Boost"
        measures="A paid placement that moves your storefront up the Meet your coach directory for a set number of days. Charged once, up front, at the price an admin sets for each placement -- separate from the platform fee on your sales."
      >
        {!boost.optIn ? (
          <Empty>
            Boosting is off. Turn it on in{' '}
            <Link href="/coach/provider-dashboard/settings" className="underline">
              Settings
            </Link>{' '}
            if you want to be offered it; nothing is charged until you choose a placement and pay.
          </Empty>
        ) : (
          <div className="space-y-3">
            {boost.live && (
              <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                Boosted: {PLACEMENT_LABEL[boost.live.placement as keyof typeof PLACEMENT_LABEL] ?? boost.live.placement} until{' '}
                {boost.live.until.toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })}. It ends on its own.
              </p>
            )}
            {boost.request?.status === 'PENDING' || boost.request?.status === 'PAID' ? (
              <Empty>
                {boost.request.status === 'PENDING'
                  ? 'Your boost request is waiting for review.'
                  : 'Your payment is being confirmed.'}
              </Empty>
            ) : boost.request?.status === 'APPROVED' ? (
              <>
                <p className="text-sm text-slate-600">Approved. Choose a placement to pay for and go live:</p>
                <CoachBoostActions mode="pay" requestId={boost.request.id} />
              </>
            ) : (
              <>
                {boost.request?.status === 'CHANGES_REQUESTED' || boost.request?.status === 'REJECTED' ? (
                  <p className="text-sm text-slate-600">
                    Your last request was {boost.request.status === 'REJECTED' ? 'declined' : 'sent back for changes'}
                    {boost.request.adminNote ? `: ${boost.request.adminNote}` : '.'}
                  </p>
                ) : null}
                {!boost.live && <CoachBoostActions mode="request" requestId={null} />}
              </>
            )}
          </div>
        )}
      </Panel>
    </div>
  )
}

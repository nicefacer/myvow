import Link from 'next/link'
import { CalendarClock } from 'lucide-react'
import { requireUser } from '@/lib/session'
import { listCoachOrders } from '@/lib/coach-products/orders'
import { formatPriceCents } from '@/lib/coach-products/pricing'
import { OrderActions, type OrderAction } from '@/components/coach/orders/OrderActions'
import { AddOnPanel } from '@/components/addons/AddOnPanel'
import { listAddOns } from '@/lib/addons/addons'
import { StorefrontAnalytics } from '@/components/coach/bookings/StorefrontAnalytics'
import { RankingPanel } from '@/components/coach/bookings/RankingPanel'
import { isSearchPeriod } from '@/lib/coach-storefront/analytics'
import { prisma } from '@/lib/prisma'

export const metadata = { title: 'My Bookings | MyVow' }
export const dynamic = 'force-dynamic'

/**
 * My Bookings, section 1: Gigs (spec 6). Three lanes over the coach's paid
 * product orders, soonest due first, with the moves that drive the state
 * machine. My Schedule stays calendar-only; gig delivery lives here.
 *
 * Every figure is read from real orders and storefront events. With none,
 * each section says so -- no sample data. Sections 2-5 (searches, gigs
 * performance, checkout, errors) read CoachStorefrontEvent; 6 (improvement)
 * suggests changes from those numbers; 7 (boost) is a later step.
 */

type CoachOrder = Awaited<ReturnType<typeof listCoachOrders>>[number]

const LANES: { key: string; title: string; hint: string; statuses: string[] }[] = [
  { key: 'landed', title: 'Just landed', hint: 'Paid and waiting for you to start.', statuses: ['PAID'] },
  {
    key: 'delivering',
    title: 'Still delivering',
    hint: 'In progress, or delivered and waiting for the client.',
    statuses: ['DELIVERING', 'DELIVERED'],
  },
  { key: 'delivered', title: 'Delivered', hint: 'Accepted. Paid out after the refund hold.', statuses: ['ACCEPTED'] },
]

function day(d: Date | null): string | null {
  return d ? d.toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' }) : null
}

function actionsFor(order: CoachOrder): OrderAction[] {
  if (order.status === 'PAID') return ['start']
  if (order.status === 'DELIVERING') return ['deliver']
  return []
}

function statusLine(order: CoachOrder): string {
  switch (order.status) {
    case 'PAID':
      return order.dueAt ? `Due ${day(order.dueAt)}` : 'No delivery date set'
    case 'DELIVERING':
      return order.sentBackAt
        ? 'Sent back by the client for changes'
        : order.dueAt
          ? `In progress -- due ${day(order.dueAt)}`
          : 'In progress'
    case 'DELIVERED':
      return `Delivered ${day(order.deliveredAt)} -- waiting for the client`
    case 'ACCEPTED':
      return order.transferredAt ? `Paid out ${day(order.transferredAt)}` : `Accepted ${day(order.acceptedAt)} -- payout pending`
    default:
      return order.status
  }
}

export default async function MyBookingsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>
}) {
  const { period } = await searchParams
  const user = await requireUser('/auth/o/login')
  const [orders, profile] = await Promise.all([
    listCoachOrders(user.id),
    prisma.coachProfile.findUnique({ where: { userId: user.id }, select: { id: true } }),
  ])
  // Add-ons a client has asked for on work in progress. Shown on the order
  // itself, because deciding "free, priced, or no" needs the job in front of
  // you -- and because an unanswered request is a client waiting.
  const addOnsByOrder = new Map(
    await Promise.all(
      orders.map(
        async (order) =>
          [
            order.id,
            await listAddOns({
              parentSurface: 'COACH_ORDER',
              parentSurfaceId: order.id,
              viewerUserId: user.id,
            }),
          ] as const
      )
    )
  )
  const refunded = orders.filter((o) => o.status === 'REFUNDED').length

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">My Bookings</h1>
        <p className="text-slate-500 mt-1">
          Services clients have bought from your storefront. Your calendar stays in{' '}
          <Link href="/coach/provider-dashboard/schedule" className="underline">
            My Schedule
          </Link>
          .
        </p>
      </div>

      <section aria-labelledby="gigs-heading" className="space-y-3">
        <h2 id="gigs-heading" className="text-lg font-semibold text-slate-900">
          Gigs
        </h2>
        <div className="grid gap-4 lg:grid-cols-3">
          {LANES.map((lane) => {
            const inLane = orders.filter((o) => lane.statuses.includes(o.status))
            return (
              <div key={lane.key} className="rounded-2xl border border-slate-200 bg-white">
                <div className="border-b border-slate-100 bg-slate-50/60 p-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-slate-800">{lane.title}</h3>
                    <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-600 border border-slate-200">
                      {inLane.length}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">{lane.hint}</p>
                </div>
                {inLane.length === 0 ? (
                  <div className="p-6 text-center">
                    <CalendarClock className="mx-auto h-8 w-8 text-slate-300" aria-hidden="true" />
                    <p className="mt-2 text-sm text-slate-400">Nothing here yet.</p>
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {inLane.map((order) => {
                      const pkg = (order.packageSnapshot ?? {}) as { name?: string }
                      return (
                        <li key={order.id} className="space-y-2 p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-medium text-slate-900">{order.titleSnapshot}</p>
                              {pkg.name && <p className="text-xs text-slate-500">{pkg.name}</p>}
                            </div>
                            <p className="shrink-0 text-sm font-semibold text-mv-plum">
                              {formatPriceCents(order.grossCents, order.currency)}
                            </p>
                          </div>
                          <p className="text-xs text-slate-500">{statusLine(order)}</p>
                          <OrderActions orderId={order.id} actions={actionsFor(order)} />
                          {(addOnsByOrder.get(order.id) ?? []).length > 0 && (
                            <AddOnPanel
                              surface="COACH_ORDER"
                              surfaceId={order.id}
                              role="SELLER"
                              initial={(addOnsByOrder.get(order.id) ?? []).map((a) => ({
                                id: a.id,
                                status: a.status,
                                request: a.request,
                                reply: a.reply,
                                freeAgreed: a.freeAgreed,
                                priceCents: a.priceCents,
                                askedAt: a.askedAt.toISOString(),
                              }))}
                            />
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
        {refunded > 0 && (
          <p className="text-xs text-slate-500">
            {refunded} refunded order{refunded === 1 ? '' : 's'} not shown.
          </p>
        )}
      </section>

      {profile && <StorefrontAnalytics profileId={profile.id} userId={user.id} period={isSearchPeriod(period) ? period : 'day'} />}

      {profile && <RankingPanel profileId={profile.id} />}
    </div>
  )
}

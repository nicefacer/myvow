import Link from 'next/link'
import { Receipt } from 'lucide-react'
import { requireUser } from '@/lib/session'
import { listBuyerOrders } from '@/lib/coach-products/orders'
import { formatPriceCents } from '@/lib/coach-products/pricing'
import { OrderActions, type OrderAction } from '@/components/coach/orders/OrderActions'
import { RaiseClaim } from '@/components/disputes/RaiseClaim'
import { AddOnPanel } from '@/components/addons/AddOnPanel'
import { claimability } from '@/lib/disputes/views'
import { listAddOns } from '@/lib/addons/addons'
import { refundBandCeilingBps, refundBandFloorBps } from '@/lib/money/refund-band'
import { prisma } from '@/lib/prisma'

export const metadata = { title: 'My Orders | MyVow' }
export const dynamic = 'force-dynamic'

/**
 * The services a member has bought from coaches (Slice 22c), with the one
 * decision that is hers to make: accept a delivery, or send it back once.
 * An unanswered delivery is accepted for her after a few days, and the page
 * says so, because the coach's payout depends on it.
 */

const STATUS_LABEL: Record<string, string> = {
  PAID: 'Waiting for your coach to start',
  DELIVERING: 'In progress',
  DELIVERED: 'Delivered -- waiting for you',
  ACCEPTED: 'Complete',
  REFUNDED: 'Refunded',
}

function day(d: Date | null): string | null {
  return d ? d.toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' }) : null
}

export default async function ServiceOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ purchase?: string }>
}) {
  const { purchase } = await searchParams
  const user = await requireUser('/auth/c/login')
  const orders = await listBuyerOrders(user.id)

  // What each order can still do, read once here rather than by each card:
  // whether a claim may be raised on it, whether one already exists, and the
  // add-ons asked for so far. An add-on is the alternative to a claim when
  // what the buyer wants is MORE work rather than money back, so the two sit
  // side by side on purpose.
  const extras = await Promise.all(
    orders.map(async (order) => {
      const [can, claim, addOns] = await Promise.all([
        claimability({ surface: 'COACH_ORDER', surfaceId: order.id, buyerUserId: user.id }),
        prisma.disputeClaim.findFirst({
          where: { surface: 'COACH_ORDER', surfaceId: order.id },
          select: { id: true, status: true },
        }),
        listAddOns({ parentSurface: 'COACH_ORDER', parentSurfaceId: order.id, viewerUserId: user.id }),
      ])
      return { orderId: order.id, can, claim, addOns }
    })
  )
  const extrasFor = (orderId: string) => extras.find((e) => e.orderId === orderId)
  const bandFloorBps = refundBandFloorBps()
  const bandCeilingBps = refundBandCeilingBps()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">My Orders</h1>
        <p className="mt-1 text-slate-500">Services you have bought from coaches.</p>
      </div>

      {purchase === 'complete' && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          Thank you. Your payment is being confirmed; your order appears here as soon as it is.
        </p>
      )}
      {purchase === 'cancelled' && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Checkout was cancelled. You have not been charged.
        </p>
      )}

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <Receipt className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-3 text-sm text-slate-500">You have not bought a service yet.</p>
          <Link
            href="/client/dashboard/meet-your-coach"
            className="mt-4 inline-block rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white"
          >
            Meet a coach
          </Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {orders.map((order) => {
            const pkg = (order.packageSnapshot ?? {}) as { name?: string }
            const actions: OrderAction[] =
              order.status === 'DELIVERED' ? (order.sentBackAt ? ['accept'] : ['accept', 'send_back']) : []
            return (
              <li key={order.id} className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">{order.titleSnapshot}</p>
                    {pkg.name && <p className="text-sm text-slate-500">{pkg.name}</p>}
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-mv-plum">
                      {formatPriceCents(order.grossCents + order.taxCents, order.currency)}
                    </p>
                    {order.taxCents > 0 && (
                      <p className="text-xs text-slate-400">incl. {formatPriceCents(order.taxCents, order.currency)} tax</p>
                    )}
                  </div>
                </div>
                <p className="mt-2 text-sm text-slate-600">
                  {STATUS_LABEL[order.status] ?? order.status}
                  {order.dueAt && (order.status === 'PAID' || order.status === 'DELIVERING')
                    ? ` -- due ${day(order.dueAt)}`
                    : ''}
                </p>
                {order.status === 'DELIVERED' && (
                  <p className="mt-1 text-xs text-slate-500">
                    If you do nothing, the delivery is accepted for you after a few days.
                    {order.sentBackAt ? ' You have already sent this back once.' : ''}
                  </p>
                )}
                <div className="mt-3">
                  <OrderActions orderId={order.id} actions={actions} />
                </div>

                {(() => {
                  const extra = extrasFor(order.id)
                  if (!extra) return null
                  return (
                    <>
                      {extra.claim ? (
                        <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                          You have a claim open on this order.{' '}
                          <Link href={`/client/dashboard/claims/${extra.claim.id}`} className="font-semibold underline">
                            Open it
                          </Link>
                        </p>
                      ) : extra.can?.canClaim ? (
                        <div className="mt-3">
                          <RaiseClaim
                            surface="COACH_ORDER"
                            surfaceId={order.id}
                            grossCents={extra.can.grossCents}
                            currency={extra.can.currency}
                            bandFloorBps={bandFloorBps}
                            bandCeilingBps={bandCeilingBps}
                            partyStage
                          />
                        </div>
                      ) : null}

                      {(extra.addOns.length > 0 || extra.can?.canClaim) && (
                        <AddOnPanel
                          surface="COACH_ORDER"
                          surfaceId={order.id}
                          role="BUYER"
                          initial={extra.addOns.map((a) => ({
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
                    </>
                  )
                })()}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

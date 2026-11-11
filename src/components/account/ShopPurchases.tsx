import { Download, Package } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import type { listBuyerShopOrders } from '@/lib/shop/buyer'

/**
 * "Your shop purchases" on every dashboard's Settings page (Slice 23e): each
 * paid order, a Download link for each digital item, and the shipping state
 * of physical goods. The link is checked again on every click (canReadMedia),
 * so a refunded item stops downloading.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
type Orders = Awaited<ReturnType<typeof listBuyerShopOrders>>

const SHIP_LABEL: Record<string, string> = {
  PENDING: 'Being prepared',
  PROCESSING: 'Being prepared',
  SHIPPED: 'Shipped',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
}

export function ShopPurchases({ orders }: { orders: Orders }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
      <h2 className="font-semibold text-lg text-mv-plum mb-1 flex items-center gap-2">
        <Package className="w-5 h-5 text-mv-rose-ink" aria-hidden="true" />
        Your shop purchases
      </h2>
      <p className="text-sm text-slate-500 mb-5">Downloads for digital products, and where your physical orders are.</p>
      {orders.length === 0 ? (
        <p className="text-sm text-slate-500">You have not bought anything from the shop yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {orders.map((o) => (
            <li key={o.id} className="py-3.5 space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-medium text-slate-900">{o.orderNumber}</p>
                <p className="text-xs text-slate-500">
                  {o.paidAt.toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })} &middot;{' '}
                  {formatCurrency(o.totalCents / 100)}
                  {o.paymentStatus === 'REFUNDED' ? ' -- refunded' : ''}
                </p>
              </div>
              <ul className="space-y-1">
                {o.items.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-slate-700">
                      {i.name} {i.quantity > 1 ? <span className="text-slate-500">&times; {i.quantity}</span> : null}
                      {i.refunded ? <span className="ml-2 text-xs text-red-700">Refunded</span> : null}
                    </span>
                    {i.downloadHref ? (
                      <a
                        href={i.downloadHref}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-mv-plum hover:bg-mv-mist"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Download
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
              {o.shipping && (
                <p className="text-xs text-slate-600">
                  {SHIP_LABEL[o.shipping.status] ?? o.shipping.status}
                  {o.shipping.carrier ? ` with ${o.shipping.carrier}` : ''}
                  {o.shipping.trackingNumber ? ` -- tracking ${o.shipping.trackingNumber}` : ''}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

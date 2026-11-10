'use client'

import { useCallback, useEffect, useState } from 'react'
import { ShoppingBag, Loader2 } from 'lucide-react'
import { formatCurrency, formatDate } from '@/lib/utils'
import { TableScroll } from '@/components/ui/table-scroll'

/**
 * Shop orders (Slice 23d): every paid or refunded order, each line with its
 * seller (MyVow or a member seller), the Model A breakdown, logistics for
 * MyVow's physical goods, and per-line refunds of the product price only.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

type Item = {
  id: string
  quantity: number
  unitPriceCents: number | null
  sellerName: string
  refundedCents: number
  refundedAt: string | null
  product: { name: string; isPhysical: boolean }
}
type Order = {
  id: string
  orderNumber: string
  buyerName: string
  paymentStatus: string
  fulfillmentStatus: string
  carrier: string | null
  trackingNumber: string | null
  shippingAddress: string
  productsCents: number | null
  shippingCents: number | null
  adminFeeCents: number | null
  processingFeeCents: number | null
  taxCents: number | null
  totalCents: number | null
  paidAt: string | null
  createdAt: string
  hasPhysical: boolean
  items: Item[]
}

const c = (cents: number | null | undefined) => formatCurrency((cents ?? 0) / 100)
const NEXT_STATUS: Record<string, string[]> = {
  PENDING: ['PROCESSING', 'SHIPPED', 'CANCELLED'],
  PROCESSING: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
}

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<Order[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/shop/orders', { cache: 'no-store' })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? 'Could not load orders.')
      setOrders(body.orders)
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="container mx-auto px-4 py-8 space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <ShoppingBag className="h-6 w-6" />
          Shop orders
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Ship MyVow&rsquo;s physical goods and refund order lines here. A refund returns the product price only; the
          transaction fees are kept, and a seller&rsquo;s line is taken back from their balance.
        </p>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!orders ? (
        <Loader2 className="h-5 w-5 animate-spin text-slate-500" aria-label="Loading orders" />
      ) : orders.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-500">No paid shop orders yet.</p>
      ) : (
        <ul className="space-y-4">
          {orders.map((o) => (
            <OrderCard key={o.id} order={o} onChanged={load} />
          ))}
        </ul>
      )}
    </div>
  )
}

function OrderCard({ order, onChanged }: { order: Order; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [carrier, setCarrier] = useState(order.carrier ?? '')
  const [tracking, setTracking] = useState(order.trackingNumber ?? '')

  async function send(label: string, url: string, init: RequestInit) {
    setBusy(label)
    setError(null)
    try {
      const res = await fetch(url, init)
      if (!res.ok) {
        const body = await res.json().catch(() => null)
        setError(body?.error ?? 'That did not go through.')
        return
      }
      onChanged()
    } catch {
      setError('That did not go through. Please check your connection.')
    } finally {
      setBusy(null)
    }
  }

  function logistics(status?: string) {
    return send(status ?? 'save', `/api/admin/shop/orders/${order.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ carrier, trackingNumber: tracking, ...(status ? { status } : {}) }),
    })
  }

  function refund(item: Item) {
    const amount = (item.unitPriceCents ?? 0) * item.quantity - item.refundedCents
    if (!window.confirm(`Refund ${c(amount)} (the product price) for "${item.product.name}"? Transaction fees are not refunded.`)) return
    return send(`refund-${item.id}`, `/api/admin/shop/order-items/${item.id}/refund`, { method: 'POST' })
  }

  return (
    <li className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-slate-900">{order.orderNumber}</p>
          <p className="text-xs text-slate-500">
            {order.buyerName} &middot; {formatDate(order.paidAt ?? order.createdAt)}
          </p>
        </div>
        <div className="text-right text-sm">
          <p className="font-semibold">{c((order.totalCents ?? 0) + (order.taxCents ?? 0))}</p>
          <p className="text-xs text-slate-500">
            products {c(order.productsCents)} + shipping {c(order.shippingCents)} + admin fee {c(order.adminFeeCents)} + processing{' '}
            {c(order.processingFeeCents)}
            {order.taxCents ? ` + tax ${c(order.taxCents)}` : ''}
          </p>
          <p className="text-xs font-medium">{order.paymentStatus}</p>
        </div>
      </div>

      <TableScroll label="Table"><table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-500">
            <th className="py-1 font-medium">Item</th>
            <th className="py-1 font-medium">Seller</th>
            <th className="py-1 font-medium text-right">Product price</th>
            <th className="py-1" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {order.items.map((item) => (
            <tr key={item.id}>
              <td className="py-2">
                {item.product.name} &times; {item.quantity}
                {item.product.isPhysical ? <span className="ml-2 text-xs text-slate-500">physical</span> : null}
              </td>
              <td className="py-2 text-slate-600">{item.sellerName}</td>
              <td className="py-2 text-right tabular-nums">{c((item.unitPriceCents ?? 0) * item.quantity)}</td>
              <td className="py-2 text-right">
                {item.refundedAt ? (
                  <span className="text-xs text-red-700">Refunded {c(item.refundedCents)}</span>
                ) : order.paymentStatus === 'PAID' ? (
                  <button
                    type="button"
                    onClick={() => refund(item)}
                    disabled={busy !== null}
                    className="rounded-lg border border-slate-200 px-2 py-1 text-xs disabled:opacity-50"
                  >
                    {busy === `refund-${item.id}` ? 'Refunding' : 'Refund'}
                  </button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table></TableScroll>

      {order.hasPhysical && order.paymentStatus === 'PAID' && (
        <div className="rounded-xl bg-slate-50 p-4 space-y-3">
          <p className="text-sm font-medium text-slate-800">
            Shipping &middot; <span className="font-normal">{order.fulfillmentStatus.toLowerCase()}</span>
          </p>
          <p className="text-xs text-slate-600 whitespace-pre-wrap">{order.shippingAddress}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs text-slate-600">
              Carrier
              <input value={carrier} onChange={(e) => setCarrier(e.target.value)} maxLength={80} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" />
            </label>
            <label className="text-xs text-slate-600">
              Tracking number
              <input value={tracking} onChange={(e) => setTracking(e.target.value)} maxLength={120} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => logistics()} disabled={busy !== null} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm disabled:opacity-50">
              {busy === 'save' ? 'Saving' : 'Save details'}
            </button>
            {(NEXT_STATUS[order.fulfillmentStatus] ?? []).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => logistics(s)}
                disabled={busy !== null}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy === s ? 'Saving' : `Mark ${s.toLowerCase()}`}
              </button>
            ))}
          </div>
        </div>
      )}
      <div role="alert" className="text-sm text-red-700 empty:hidden">{error}</div>
    </li>
  )
}

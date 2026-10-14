'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'

/**
 * The cart's order summary, priced by the server (Slice 23, Model A): product
 * prices, shipping, transaction fees and the total before tax -- exactly what
 * checkout will charge. Replaces a summary that showed an invented 8% tax and
 * a flat shipping charge that matched nothing Stripe was asked for.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

type Quote = {
  products: number
  shipping: number
  adminFee: number
  processingFee: number
  transactionFees: number
  total: number
  taxAddedAtCheckout: boolean
  needsSignIn: boolean
}

export function ShopOrderSummary({
  items,
  onQuote,
}: {
  items: { productId: string; quantity: number }[]
  /** Lets the cart know whether checkout can go ahead. */
  onQuote?: (state: { ok: boolean; needsSignIn: boolean }) => void
}) {
  const [quote, setQuote] = useState<Quote | null>(null)
  const [error, setError] = useState<string | null>(null)
  const key = JSON.stringify(items.map((i) => [i.productId, i.quantity]))

  useEffect(() => {
    let cancelled = false
    setError(null)
    fetch('/api/shop/quote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })) }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (cancelled) return
        if (!res.ok) {
          setQuote(null)
          setError(data?.error ?? 'Could not price your cart.')
          onQuote?.({ ok: false, needsSignIn: false })
          return
        }
        setQuote(data as Quote)
        onQuote?.({ ok: true, needsSignIn: Boolean(data?.needsSignIn) })
      })
      .catch(() => {
        if (!cancelled) {
          setError('Could not price your cart. Check your connection.')
          onQuote?.({ ok: false, needsSignIn: false })
        }
      })
    return () => {
      cancelled = true
    }
    // `key` stands for `items`: refetch when the ids or quantities change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (error) {
    return (
      <p role="alert" className="text-sm text-red-700">
        {error}
      </p>
    )
  }
  if (!quote) return <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label="Pricing your cart" />

  return (
    <div className="space-y-2 text-sm">
      <div className="flex justify-between">
        <span>Products</span>
        <span>{formatCurrency(quote.products)}</span>
      </div>
      {quote.shipping > 0 && (
        <div className="flex justify-between">
          <span>Shipping</span>
          <span>{formatCurrency(quote.shipping)}</span>
        </div>
      )}
      <div className="flex justify-between">
        <span title="MyVow's service fee plus card processing">Transaction fees</span>
        <span>{formatCurrency(quote.transactionFees)}</span>
      </div>
      <div className="border-t pt-3 flex justify-between font-bold text-lg">
        <span>Total</span>
        <span>{formatCurrency(quote.total)}</span>
      </div>
      {quote.taxAddedAtCheckout && <p className="text-xs text-slate-500">Tax, where it applies, is added at checkout.</p>}
      <p className="text-xs text-slate-500">
        Transaction fees cover MyVow&rsquo;s service fee and card processing. If an order is refunded, the product price is
        returned; transaction fees are not.
      </p>
    </div>
  )
}

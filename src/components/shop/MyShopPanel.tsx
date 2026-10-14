'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2, Upload, Send, Archive, FileCheck2 } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { uploadShopMedia } from './uploadShopMedia'

/**
 * My Shop (Slice 23): a seller's own corner of the shop, on whichever
 * dashboard they use (coach, staff, ambassador). Multi-tenant by
 * construction -- it reads /api/shop/seller, which only ever returns the
 * caller's own balance, listings and sales.
 *
 * Owner decisions: no Stripe account is needed to sell; the seller receives
 * the product price (buyers pay transaction fees on top); a sale shows here as
 * soon as it is paid and becomes withdrawable after the refund hold. Sellers
 * list digital products only.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

const CATEGORIES = ['Books', 'Devotionals', 'Courses', 'Music', 'Art']

type Balance = {
  availableCents: number
  pendingCents: number
  lifetimeSalesCents: number
  refundedCents: number
  withdrawnCents: number
  adjustedCents: number
  spentCents: number
  nextAvailableAt: string | null
}
type Listing = {
  id: string
  name: string
  slug: string
  status: string
  price: string
  salePrice: string | null
  category: string
  digitalMediaId: string | null
  paidSales: number
}
type Payouts = {
  ready: boolean
  via: 'counselor' | 'shop' | 'none'
  minWithdrawalCents: number
  history: { id: string; amountCents: number; status: string; createdAt: string }[]
}
type Sale = {
  id: string
  productName: string
  orderNumber: string
  soldAt: string
  quantity: number
  earningCents: number
  refunded: boolean
}

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  PENDING_APPROVAL: 'Waiting for review',
  PUBLISHED: 'On sale',
  ARCHIVED: 'Archived',
  OUT_OF_STOCK: 'Unavailable',
}

const cents = (c: number) => formatCurrency(c / 100)
const day = (iso: string) => new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })

export function MyShopPanel({ shopPath }: { shopPath: string }) {
  const [data, setData] = useState<{ balance: Balance; products: Listing[]; sales: Sale[]; payouts: Payouts } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/shop/seller', { cache: 'no-store' })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error ?? 'Could not load your shop.')
      setData(body)
      setLoadError(null)
    } catch (err) {
      setLoadError((err as Error).message)
    }
  }, [])

  useEffect(() => {
    // Back from Stripe onboarding: reconcile first, so a missed webhook does
    // not leave withdrawals closed.
    const back = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('payouts')
    if (back) {
      void fetch('/api/shop/payout-account', { cache: 'no-store' }).finally(() => void load())
    } else {
      void load()
    }
  }, [load])

  if (loadError) return <p role="alert" className="text-sm text-red-700">{loadError}</p>
  if (!data) return <Loader2 className="h-5 w-5 animate-spin text-slate-400" aria-label="Loading your shop" />

  const { balance, products, sales, payouts } = data

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">My Shop</h1>
        <p className="mt-1 max-w-3xl text-slate-500">
          Sell digital products in the{' '}
          <Link href={shopPath} className="underline">
            MyVow shop
          </Link>
          . You receive the full product price; buyers pay the transaction fees on top. A sale appears here as soon as it is
          paid and can be withdrawn once the refund period has passed. Your earnings are held in your MyVow wallet; you
          can pay for boosts from it or withdraw it to your connected bank.
        </p>
      </div>

      <section aria-label="Your wallet" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Available to withdraw" value={cents(balance.availableCents)} />
        <Stat
          label="Pending"
          value={cents(balance.pendingCents)}
          hint={balance.nextAvailableAt ? `Next available ${day(balance.nextAvailableAt)}` : undefined}
        />
        <Stat label="Total sales" value={cents(balance.lifetimeSalesCents)} hint={balance.refundedCents ? `${cents(balance.refundedCents)} refunded` : undefined} />
        <Stat
          label="Withdrawn"
          value={cents(balance.withdrawnCents)}
          hint={
            [
              balance.spentCents ? `${cents(balance.spentCents)} spent in MyVow` : '',
              balance.adjustedCents > 0 ? `${cents(balance.adjustedCents)} debited by MyVow` : '',
              balance.adjustedCents < 0 ? `${cents(-balance.adjustedCents)} credited by MyVow` : '',
            ]
              .filter(Boolean)
              .join(', ') || undefined
          }
        />
      </section>

      <PayoutBox payouts={payouts} availableCents={balance.availableCents} onChanged={load} />

      <NewListing onCreated={load} />

      <section aria-labelledby="listings-heading" className="space-y-3">
        <h2 id="listings-heading" className="text-lg font-semibold text-slate-900">
          Your products
        </h2>
        {products.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-500">
            You have not listed anything yet.
          </p>
        ) : (
          <ul className="space-y-3">
            {products.map((p) => (
              <ListingRow key={p.id} listing={p} onChanged={load} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="sales-heading" className="space-y-3">
        <h2 id="sales-heading" className="text-lg font-semibold text-slate-900">
          Your sales
        </h2>
        {sales.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-500">No sales yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th className="px-4 py-2 font-medium">Date</th>
                  <th className="px-4 py-2 font-medium">Product</th>
                  <th className="px-4 py-2 font-medium">Order</th>
                  <th className="px-4 py-2 font-medium text-right">Qty</th>
                  <th className="px-4 py-2 font-medium text-right">You receive</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sales.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-2 text-slate-600">{day(s.soldAt)}</td>
                    <td className="px-4 py-2 text-slate-900">{s.productName}</td>
                    <td className="px-4 py-2 text-slate-500">{s.orderNumber}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{s.quantity}</td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {s.refunded ? <span className="text-slate-400 line-through">{cents(s.earningCents)}</span> : cents(s.earningCents)}
                      {s.refunded && <span className="ml-2 text-xs text-red-700">Refunded</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

function PayoutBox({ payouts, availableCents, onChanged }: { payouts: Payouts; availableCents: number; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function setUp() {
    setBusy('setup')
    setError(null)
    try {
      const res = await fetch('/api/shop/payout-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ returnPath: window.location.pathname }),
      })
      const body = await res.json().catch(() => null)
      if (res.ok && body?.url) {
        window.location.href = body.url
        return
      }
      setError(body?.error ?? 'Could not open payout setup.')
    } catch {
      setError('Could not open payout setup. Please check your connection.')
    } finally {
      setBusy(null)
    }
  }

  async function withdrawAll() {
    setBusy('withdraw')
    setError(null)
    try {
      const res = await fetch('/api/shop/withdraw', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      const body = await res.json().catch(() => null)
      if (!res.ok) setError(body?.error ?? 'The withdrawal did not go through.')
      onChanged()
    } catch {
      setError('The withdrawal did not go through. Please check your connection.')
    } finally {
      setBusy(null)
    }
  }

  const canWithdraw = payouts.ready && availableCents >= payouts.minWithdrawalCents
  return (
    <section aria-labelledby="payouts-heading" className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
      <h2 id="payouts-heading" className="font-semibold text-slate-900">
        Withdraw your earnings
      </h2>
      {!payouts.ready ? (
        <>
          <p className="text-sm text-slate-600">
            {payouts.via === 'none'
              ? 'You can sell without one, but to withdraw you need a payout account. Stripe holds your bank details; MyVow never sees them.'
              : 'Stripe is still checking your payout details. Finish setup to withdraw.'}
          </p>
          <button
            type="button"
            onClick={setUp}
            disabled={busy !== null}
            className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy === 'setup' ? 'Opening Stripe' : payouts.via === 'none' ? 'Set up payouts' : 'Finish payout setup'}
          </button>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={withdrawAll}
            disabled={busy !== null || !canWithdraw}
            className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy === 'withdraw' ? 'Sending' : `Withdraw ${cents(Math.max(0, availableCents))}`}
          </button>
          {!canWithdraw && (
            <p className="text-sm text-slate-500">
              {availableCents < 0
                ? 'Your wallet is below zero (a refund or an amount owed to MyVow); new sales repay it first.'
                : `Withdrawals start at ${cents(payouts.minWithdrawalCents)}.`}
            </p>
          )}
        </div>
      )}
      {payouts.history.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm">
          {payouts.history.map((p) => (
            <li key={p.id} className="flex justify-between py-1.5">
              <span className="text-slate-600">{day(p.createdAt)}</span>
              <span className="tabular-nums">
                {cents(p.amountCents)}{' '}
                <span className={p.status === 'FAILED' ? 'text-red-700' : 'text-slate-500'}>
                  {p.status === 'PAID' ? 'sent' : p.status === 'FAILED' ? 'failed, returned to balance' : 'processing'}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div role="alert" className="text-sm text-red-700 empty:hidden">
        {error}
      </div>
    </section>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-xl font-semibold tabular-nums text-slate-900">{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

function NewListing({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState(CATEGORIES[0])
  const [price, setPrice] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white">
        Sell a digital product
      </button>
    )
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description, category, price: Number(price) }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        setError(body?.error ?? 'Not saved. Please try again.')
        return
      }
      setName('')
      setDescription('')
      setPrice('')
      setOpen(false)
      onCreated()
    } catch {
      setError('Not saved. Please check your connection.')
    } finally {
      setSaving(false)
    }
  }

  const input = 'mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm'
  return (
    <form onSubmit={save} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="font-semibold text-slate-900">Sell a digital product</h2>
      <p className="text-xs text-slate-500">
        Save it as a draft, attach the file buyers will download, then submit it for review. It goes on sale once an admin
        approves it.
      </p>
      <label className="block text-sm">
        <span className="text-slate-700">Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} required minLength={3} maxLength={150} className={input} />
      </label>
      <label className="block text-sm">
        <span className="text-slate-700">Short description</span>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} required minLength={10} maxLength={500} rows={3} className={input} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="text-slate-700">Category</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={input}>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="text-slate-700">Your price (USD) -- what you receive</span>
          <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" required placeholder="12.00" className={input} />
        </label>
      </div>
      <div role="alert" className="text-sm text-red-700 empty:hidden">
        {error}
      </div>
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="rounded-lg bg-mv-plum px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {saving ? 'Saving' : 'Save draft'}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm">
          Cancel
        </button>
      </div>
    </form>
  )
}

function ListingRow({ listing, onChanged }: { listing: Listing; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const editable = listing.status === 'DRAFT'

  async function run(label: string, fn: () => Promise<Response>) {
    setBusy(label)
    setError(null)
    try {
      const res = await fn()
      if (!res.ok) {
        const body = await res.json().catch(() => null)
        setError(body?.error ?? 'That did not go through.')
        return
      }
      onChanged()
    } catch (err) {
      setError((err as Error).message || 'That did not go through.')
    } finally {
      setBusy(null)
    }
  }

  const attach = (purpose: 'shop-product-file' | 'shop-product-image') => async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    await run(purpose, async () => {
      const mediaId = await uploadShopMedia(listing.id, purpose, file)
      const patch =
        purpose === 'shop-product-file' ? { digitalMediaId: mediaId } : { images: [`/api/media/objects/${mediaId}`] }
      return fetch(`/api/products/${encodeURIComponent(listing.slug)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
    })
  }

  return (
    <li className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium text-slate-900">{listing.name}</p>
          <p className="text-xs text-slate-500">
            {listing.category} &middot; you receive {formatCurrency(Number(listing.salePrice ?? listing.price))} &middot;{' '}
            {listing.paidSales} sold
          </p>
        </div>
        <span className="rounded-full border border-slate-200 px-2 py-0.5 text-xs text-slate-600">
          {STATUS_LABEL[listing.status] ?? listing.status}
        </span>
      </div>
      <p className="flex items-center gap-1.5 text-xs text-slate-600">
        <FileCheck2 className={`h-3.5 w-3.5 ${listing.digitalMediaId ? 'text-emerald-600' : 'text-slate-300'}`} aria-hidden="true" />
        {listing.digitalMediaId ? 'Download file attached' : 'No download file yet'}
      </p>
      {listing.status !== 'ARCHIVED' && (
        <div className="flex flex-wrap gap-2">
          {editable && (
            <>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                {busy === 'shop-product-file' ? 'Uploading' : listing.digitalMediaId ? 'Replace file' : 'Attach file'}
                <input type="file" className="sr-only" accept=".pdf,.epub,.mp3,.m4a,.mp4,.zip" onChange={attach('shop-product-file')} disabled={busy !== null} />
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                {busy === 'shop-product-image' ? 'Uploading' : 'Picture'}
                <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" onChange={attach('shop-product-image')} disabled={busy !== null} />
              </label>
              <button
                type="button"
                disabled={busy !== null || !listing.digitalMediaId}
                onClick={() => run('submit', () => fetch(`/api/products/${encodeURIComponent(listing.slug)}/submit`, { method: 'POST' }))}
                className="inline-flex items-center gap-1.5 rounded-lg bg-mv-plum px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                {busy === 'submit' ? 'Submitting' : 'Submit for review'}
              </button>
            </>
          )}
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => run('archive', () => fetch(`/api/products/${encodeURIComponent(listing.slug)}`, { method: 'DELETE' }))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-600"
          >
            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
            {busy === 'archive' ? 'Archiving' : 'Take off sale'}
          </button>
        </div>
      )}
      <div role="alert" className="text-sm text-red-700 empty:hidden">
        {error}
      </div>
    </li>
  )
}

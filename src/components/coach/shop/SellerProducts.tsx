'use client'

/**
 * The seller half of the coach's Shop page: upload a digital product, watch it
 * through review, and see what it has sold.
 *
 * The buying half is a link to /shop, because the coach buys there exactly as
 * anybody else does -- rebuilding a browse-and-cart experience inside the
 * dashboard would be a second shop to keep in step with the first.
 */

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Plus,
  ShoppingBag,
  Wallet,
  X,
} from 'lucide-react'

const API = '/api/coach/shop'

const CATEGORIES = [
  'Books',
  'Devotionals',
  'Music',
  'Art',
  'Courses',
  'Worksheets',
  'Templates',
] as const

const FIELD =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-plum-500'

interface Row {
  id: string
  name: string
  slug: string
  category: string
  price: string
  currency: string
  status: string
  rejectionReason: string | null
  unitsSold: number
  grossRevenue: string
  publicHref: string | null
}

interface Totals {
  listed: number
  awaitingReview: number
  unitsSold: number
  grossRevenue: string
}

const STATUS_STYLE: Record<string, string> = {
  PUBLISHED: 'bg-emerald-50 text-emerald-700',
  PENDING_APPROVAL: 'bg-amber-50 text-amber-700',
  DRAFT: 'bg-slate-100 text-slate-600',
  ARCHIVED: 'bg-slate-100 text-slate-500',
}

/** What the seller should read, not the enum. */
function statusLabel(status: string): string {
  if (status === 'PENDING_APPROVAL') return 'In review'
  if (status === 'PUBLISHED') return 'On sale'
  if (status === 'DRAFT') return 'Sent back'
  return status.charAt(0) + status.slice(1).toLowerCase()
}

export function SellerProducts() {
  const [rows, setRows] = useState<Row[]>([])
  const [totals, setTotals] = useState<Totals | null>(null)
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch(API)
      if (!res.ok) throw new Error('Could not load your products.')
      const data = await res.json()
      setRows(data.products ?? [])
      setTotals(data.totals ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your products.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function submit(form: HTMLFormElement) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const data = new FormData(form)
      const res = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: String(data.get('name') ?? ''),
          description: String(data.get('description') ?? ''),
          longDescription: String(data.get('longDescription') ?? '') || null,
          category: String(data.get('category') ?? 'Books'),
          // A decimal string all the way to the Decimal column.
          price: String(data.get('price') ?? ''),
          digitalAsset: String(data.get('digitalAsset') ?? ''),
          images: String(data.get('images') ?? '') || null,
          tags: String(data.get('tags') ?? '') || null,
        }),
      })
      const result = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(result?.error ?? 'Could not submit.')
      setNotice(
        'Submitted. An admin reviews it before it goes on sale, and you will be told either way.'
      )
      setOpen(false)
      form.reset()
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit.')
    } finally {
      setBusy(false)
    }
  }

  const stats = [
    { icon: ShoppingBag, label: 'On sale', value: totals ? String(totals.listed) : '--' },
    { icon: Loader2, label: 'In review', value: totals ? String(totals.awaitingReview) : '--' },
    { icon: Download, label: 'Downloads sold', value: totals ? String(totals.unitsSold) : '--' },
    { icon: Wallet, label: 'Gross', value: totals ? `$${totals.grossRevenue}` : '--' },
  ]

  return (
    <div className="space-y-8">
      {notice && (
        <p className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> {notice}
        </p>
      )}
      {error && (
        <p className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4"
          >
            <div className="rounded-xl bg-mv-mist p-2.5">
              <stat.icon className="h-5 w-5 text-mv-plum" />
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                {stat.label}
              </p>
              <p className="text-2xl font-bold text-plum-950">{stat.value}</p>
            </div>
          </div>
        ))}
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-lg text-mv-plum">What I sell</h2>
            <p className="mt-1 max-w-xl text-sm text-slate-500">
              Digital products only &mdash; nothing to ship and nothing to run out of. Approved
              products appear in{' '}
              <Link href="/shop" className="underline hover:text-mv-plum">
                MyVow Shopping
              </Link>{' '}
              for anyone to buy, and what you earn shows on your{' '}
              <Link
                href="/coach/provider-dashboard/earnings"
                className="underline hover:text-mv-plum"
              >
                earnings page
              </Link>
              .
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen((v) => !v)
              setNotice(null)
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-plum-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-plum-700"
          >
            {open ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {open ? 'Close' : 'Upload a product'}
          </button>
        </div>

        {open && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submit(e.currentTarget)
            }}
            className="mb-6 space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-5"
          >
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">Name</span>
              <input name="name" required maxLength={160} className={FIELD} />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">
                Short description &mdash; what a browser sees
              </span>
              <textarea name="description" required rows={3} maxLength={5000} className={FIELD} />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">
                Full description (optional)
              </span>
              <textarea name="longDescription" rows={5} maxLength={20000} className={FIELD} />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-600">Category</span>
                <select name="category" className={FIELD} defaultValue="Books">
                  {CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-600">Price (USD)</span>
                <input
                  name="price"
                  required
                  inputMode="decimal"
                  placeholder="9.99"
                  className={FIELD}
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-600">
                Download address &mdash; where the buyer gets the file
              </span>
              <input
                type="url"
                name="digitalAsset"
                required
                placeholder="https://..."
                maxLength={2000}
                className={FIELD}
              />
              <span className="block text-xs text-slate-500">
                A full address beginning with https. A relative one would resolve against
                whichever page happened to render it.
              </span>
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-600">
                  Cover image address (optional)
                </span>
                <input type="url" name="images" maxLength={2000} className={FIELD} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-600">Tags (optional)</span>
                <input name="tags" maxLength={500} placeholder="marriage, prayer" className={FIELD} />
              </label>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Submit for review
            </button>
          </form>
        )}

        {loading ? (
          <p className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading
          </p>
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            You have not uploaded a product yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2.5 pr-3 font-semibold">Product</th>
                  <th className="py-2.5 pr-3 font-semibold">Price</th>
                  <th className="py-2.5 pr-3 font-semibold">Sold</th>
                  <th className="py-2.5 pr-3 font-semibold">Gross</th>
                  <th className="py-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="py-3 pr-3">
                      <span className="font-medium text-slate-900">{row.name}</span>
                      <span className="block text-xs text-slate-500">{row.category}</span>
                      {row.status === 'DRAFT' && row.rejectionReason && (
                        <span className="mt-1 block text-xs text-red-600">
                          {row.rejectionReason}
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap text-slate-700">
                      {row.currency} {row.price}
                    </td>
                    <td className="py-3 pr-3 text-slate-700">{row.unitsSold}</td>
                    <td className="py-3 pr-3 whitespace-nowrap text-slate-700">
                      ${row.grossRevenue}
                    </td>
                    <td className="py-3">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          STATUS_STYLE[row.status] ?? 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {statusLabel(row.status)}
                      </span>
                      {row.publicHref && (
                        <Link
                          href={row.publicHref}
                          className="ml-2 inline-flex items-center gap-1 text-xs font-medium text-plum-700 hover:text-plum-900"
                        >
                          View <ExternalLink className="h-3 w-3" />
                        </Link>
                      )}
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

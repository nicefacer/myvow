'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Pencil, Trash2, Eye, EyeOff, ExternalLink, Star } from 'lucide-react'
import { formatPriceCents, fromPriceCents } from '@/lib/coach-products/pricing'

export interface ProductRow {
  id: string
  slug: string
  title: string
  productType: string
  visibility: 'DRAFT' | 'PUBLISHED' | 'PRIVATE'
  ratingAverage: number
  ratingCount: number
  reviewCount: number
  currency: string
  packages: { tier: 'BASIC' | 'STANDARD' | 'PREMIUM'; priceCents: number }[]
}

const BADGE: Record<ProductRow['visibility'], string> = {
  PUBLISHED: 'bg-green-100 text-green-800',
  DRAFT: 'bg-slate-100 text-slate-600',
  PRIVATE: 'bg-amber-100 text-amber-800',
}

export function ProductList({ initial, coachHandle }: { initial: ProductRow[]; coachHandle: string | null }) {
  const router = useRouter()
  const [rows, setRows] = useState(initial)
  const [pending, setPending] = useState<string | null>(null)

  async function remove(id: string) {
    if (!confirm('Delete this product? This cannot be undone.')) return
    setPending(id)
    const res = await fetch(`/api/coach/products/${id}`, { method: 'DELETE' })
    if (res.ok) setRows((r) => r.filter((x) => x.id !== id))
    setPending(null)
  }

  async function toggle(row: ProductRow) {
    setPending(row.id)
    const target = row.visibility === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED'
    const res = await fetch(`/api/coach/products/${row.id}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visibility: target }),
    })
    if (res.ok) {
      setRows((r) => r.map((x) => (x.id === row.id ? { ...x, visibility: target } : x)))
    } else {
      const body = await res.json().catch(() => ({}))
      alert(body?.error ?? 'Could not change visibility.')
    }
    setPending(null)
    router.refresh()
  }

  if (rows.length === 0) {
    return (
      <p className="text-sm text-slate-500">
        You have no products yet. Create your first service to start your storefront.
      </p>
    )
  }

  return (
    <div className="divide-y divide-slate-100">
      {rows.map((row) => {
        const from = fromPriceCents(row.packages.map((p) => ({ tier: p.tier, priceCents: p.priceCents })))
        return (
          <div key={row.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="font-medium text-slate-900 truncate">{row.title || 'Untitled product'}</span>
                <span className={`text-[11px] font-bold uppercase px-2 py-0.5 rounded ${BADGE[row.visibility]}`}>
                  {row.visibility}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                {from !== null ? `From ${formatPriceCents(from, row.currency)}` : 'No price set'}
                {row.reviewCount > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    {row.ratingAverage.toFixed(1)} ({row.reviewCount})
                  </span>
                )}
              </p>
            </div>
            <div className="flex items-center gap-1">
              {row.visibility === 'PUBLISHED' && coachHandle && (
                <a
                  href={`/coach/meet-your-coach/${coachHandle}/${row.slug}`}
                  target="_blank"
                  rel="noreferrer"
                  className="p-2 rounded-lg text-slate-500 hover:text-plum-600 hover:bg-slate-100"
                  aria-label="View public page"
                >
                  <ExternalLink className="w-4 h-4" />
                </a>
              )}
              <button
                type="button"
                disabled={pending === row.id}
                onClick={() => toggle(row)}
                className="p-2 rounded-lg text-slate-500 hover:text-plum-600 hover:bg-slate-100 disabled:opacity-40"
                aria-label={row.visibility === 'PUBLISHED' ? 'Unpublish' : 'Publish'}
                title={row.visibility === 'PUBLISHED' ? 'Unpublish' : 'Publish'}
              >
                {row.visibility === 'PUBLISHED' ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
              <Link
                href={`/coach/provider-dashboard/pricing/${row.id}/edit`}
                className="p-2 rounded-lg text-slate-500 hover:text-plum-600 hover:bg-slate-100"
                aria-label="Edit"
              >
                <Pencil className="w-4 h-4" />
              </Link>
              <button
                type="button"
                disabled={pending === row.id}
                onClick={() => remove(row.id)}
                className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-slate-100 disabled:opacity-40"
                aria-label="Delete"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

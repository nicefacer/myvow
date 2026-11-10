'use client'

/**
 * The testimonials on a coach's own storefront: what clients said, and whether
 * it is showing.
 *
 * The coach cannot edit a testimonial here -- the words belong to whoever gave
 * them. All she decides is whether it appears on her storefront, which matters
 * because a recording from a storefront session lands unpublished for her to
 * review, and until this page existed there was nowhere to review it.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useState } from 'react'
import { Loader2, Quote, Video } from 'lucide-react'
import type { CoachTestimonialRow } from '@/lib/testimonials/coach-testimonials'

export function ReceivedTestimonials({ initial }: { initial: CoachTestimonialRow[] }) {
  const [rows, setRows] = useState(initial)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function toggle(row: CoachTestimonialRow) {
    setBusyId(row.id)
    setError(null)
    const next = !row.isPublished
    try {
      const res = await fetch(`/api/coach/testimonials/${row.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ isPublished: next }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        throw new Error(body?.error ?? 'That did not save. Try again.')
      }
      setRows((all) => all.map((r) => (r.id === row.id ? { ...r, isPublished: next } : r)))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not save. Try again.')
    } finally {
      setBusyId(null)
    }
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center">
        <Quote className="mx-auto h-6 w-6 text-slate-300" aria-hidden="true" />
        <p className="mt-2 text-sm font-medium text-slate-900">No testimonials yet</p>
        <p className="mt-1 text-sm text-slate-500">
          Mark a session delivered on My Schedule and the client is asked how it went. What they
          write lands here for you to put on your storefront.
        </p>
      </div>
    )
  }

  const live = rows.filter((r) => r.isPublished).length

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500" role="status">
        {rows.length} testimonial{rows.length === 1 ? '' : 's'}, {live} showing on your storefront.
      </p>
      {error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}
      <ul className="space-y-3">
        {rows.map((row) => (
          <li key={row.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-sm font-medium text-slate-900">
                  {row.authorLabel}
                  {row.hasVideo ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                      <Video className="h-3 w-3" aria-hidden="true" /> video
                    </span>
                  ) : null}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">{row.createdAt.slice(0, 10)}</p>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                  row.isPublished ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                }`}
              >
                {row.isPublished ? 'Showing' : 'Waiting on you'}
              </span>
            </div>
            {row.body ? <p className="mt-3 whitespace-pre-line text-sm text-slate-700">{row.body}</p> : null}
            <button
              type="button"
              disabled={busyId === row.id}
              onClick={() => toggle(row)}
              className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {busyId === row.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {row.isPublished ? 'Take off my storefront' : 'Show on my storefront'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

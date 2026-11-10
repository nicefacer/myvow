'use client'

import { useState } from 'react'
import Link from 'next/link'
import { HeartHandshake, Star } from 'lucide-react'

interface Counselor {
  handle: string
  displayName: string
  title: string
  avatar: string | null
  specialties: string[]
  ratingAverage: number
  ratingCount: number
}

/**
 * The opt-in step between "I need help" and the marketplace.
 *
 * A button rather than parsing a yes out of the next message: consent to be
 * handed to a paid human should be an act, not an inference, and a button is
 * unambiguous for a screen reader too.
 *
 * The selection happens server-side. The client never learns who was eligible
 * or how the rotation is weighted, so the ordering cannot be gamed from here.
 */
export function CounselorOffer() {
  const [counselors, setCounselors] = useState<Counselor[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function findCounselors() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/chatrestore/recommend-counselors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: 5 }),
      })
      const payload = await res.json()
      if (!res.ok) throw new Error(payload.error ?? 'Could not load counsellors just now.')
      setCounselors(payload.counselors)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  if (counselors === null) {
    return (
      <div className="rounded-lg border border-mv-rose/30 bg-rose-50/60 p-4">
        <div className="flex items-start gap-3">
          <HeartHandshake className="mt-0.5 h-5 w-5 shrink-0 text-mv-rose-ink" aria-hidden="true" />
          <div className="flex-1">
            <p className="text-sm text-slate-700">
              Would you like me to find someone who cares? I can show you a few
              counsellors from the MyVow marketplace.
            </p>
            {error && (
              <p role="alert" className="mt-2 text-sm text-red-600">
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={findCounselors}
              disabled={loading}
              className="mt-3 rounded-lg bg-mv-rose px-4 py-2 text-sm font-medium text-mv-ink disabled:opacity-50"
            >
              {loading ? 'Finding…' : 'Yes, show me counsellors'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (counselors.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
        No counsellors are available to take new clients right now. Please try
        again shortly, or browse the full directory.
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-slate-700">
        Here are some counsellors who are taking new clients:
      </p>
      {counselors.map((c) => (
        <Link
          key={c.handle}
          href={`/coaches/${c.handle}`}
          className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 transition-colors hover:border-mv-rose/40"
        >
          {c.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={c.avatar} alt="" className="h-11 w-11 rounded-full object-cover" />
          ) : (
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-sm font-medium text-slate-500">
              {c.displayName.charAt(0)}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-slate-900">{c.displayName}</p>
            <p className="truncate text-xs text-slate-500">{c.title}</p>
          </div>
          {c.ratingCount > 0 && (
            <span className="flex shrink-0 items-center gap-1 text-xs text-slate-600">
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
              {c.ratingAverage.toFixed(1)}
              <span className="text-slate-500">({c.ratingCount})</span>
            </span>
          )}
        </Link>
      ))}
    </div>
  )
}

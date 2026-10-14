'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ShieldCheck, Star } from 'lucide-react'

interface VettedCoachCard {
  handle: string
  displayName: string
  title: string
  avatar: string | null
  specialties: string[]
  ratingAverage: number
  ratingCount: number
}

/**
 * Shown alongside SOS resources on a SEVERE escalation: a short, ranked list
 * of vetted, high-ranking, active coaches (never the marketplace's
 * fairness-weighted random rotation -- see loadVettedCoaches/pickVettedCoaches
 * in src/lib/coach-recommendations.ts). This is the "coach handoff" the
 * Slice 3 spec asks for; it fetches automatically, with no opt-in step,
 * because this screen only ever appears once safety has already decided a
 * human should be offered right now.
 */
export function VettedCoachHandoff() {
  const [coaches, setCoaches] = useState<VettedCoachCard[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch('/api/chatrestore/vetted-coaches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ count: 3 }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled) setCoaches(data.coaches ?? [])
      })
      .catch(() => {
        if (!cancelled) setError('Could not load coaches just now.')
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (error) {
    return <p className="text-sm text-red-600 mt-3">{error}</p>
  }
  if (coaches === null || coaches.length === 0) return null

  return (
    <div className="mt-8">
      <h3 className="flex items-center gap-2 text-sm font-medium text-slate-600">
        <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
        Vetted coaches available now
      </h3>
      <ul className="mt-3 space-y-3">
        {coaches.map((c) => (
          <li key={c.handle}>
            <Link
              href={`/coaches/${c.handle}`}
              className="flex items-center gap-3 rounded-lg border border-plum-200 bg-plum-50 p-4 transition-colors hover:bg-plum-100"
            >
              {c.avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.avatar} alt="" className="h-10 w-10 rounded-full object-cover shrink-0" />
              ) : (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-plum-200 text-sm font-medium text-plum-800">
                  {c.displayName.charAt(0)}
                </div>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-plum-900">{c.displayName}</span>
                <span className="block truncate text-sm text-plum-800/80">{c.title}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1 text-xs text-plum-700">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                {c.ratingAverage.toFixed(1)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

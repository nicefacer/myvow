'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Search } from 'lucide-react'
import { searchHelp, type HelpSearchEntry } from '@/lib/help/search'

/**
 * Instant search over every Help Center article. The index is built on the
 * server and passed in, so searching makes no network request.
 */
export function HelpSearch({
  index,
  initialQuery = '',
}: {
  index: HelpSearchEntry[]
  initialQuery?: string
}) {
  const [query, setQuery] = useState(initialQuery)
  const results = useMemo(() => searchHelp(index, query), [index, query])
  const searching = query.trim().length > 1

  return (
    <div className="relative mx-auto w-full max-w-2xl text-left">
      <form role="search" action="/help/search">
        <label htmlFor="help-search" className="sr-only">
          Search the Help Center
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            id="help-search"
            name="q"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search for answers, e.g. reset password, refund, quick exit"
            autoComplete="off"
            className="h-14 w-full rounded-2xl border border-slate-200 bg-white pl-12 pr-4 text-base shadow-sm outline-none transition focus:border-plum-600 focus:ring-2 focus:ring-plum-200"
          />
        </div>
      </form>

      {searching && (
        <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-2 shadow-lg" aria-live="polite">
          {results.length === 0 ? (
            <p className="px-3 py-4 text-sm text-slate-600">
              No articles match that. Try fewer words, or{' '}
              <Link href="/help/contact" className="font-medium text-plum-800 underline">
                contact support
              </Link>
              .
            </p>
          ) : (
            <ul>
              {results.map((r) => (
                <li key={r.href}>
                  <Link href={r.href} className="block rounded-xl px-3 py-3 hover:bg-rose-50 focus:bg-rose-50 focus:outline-none">
                    <span className="block text-xs font-medium uppercase tracking-wide text-plum-700">{r.category}</span>
                    <span className="block font-medium text-slate-900">{r.title}</span>
                    <span className="block text-sm text-slate-600">{r.summary}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

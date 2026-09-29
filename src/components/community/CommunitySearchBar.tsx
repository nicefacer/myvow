'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Search, X } from 'lucide-react'

type Suggestion = { id: string; title: string | null }

const DEBOUNCE_MS = 250

/**
 * Debounced type-ahead against GET /api/community/search?autocomplete=1,
 * scoped to one room when `roomId` is given (T8). Autocomplete only returns
 * {id, title} (a post with no title never matches, see search.ts), so
 * picking a suggestion re-queries the full (non-autocomplete) endpoint for
 * that exact title to resolve which room it lives in, then navigates there.
 */
export function CommunitySearchBar({
  roomId,
  communityBasePath = '/community',
  placeholder = 'Search the community...',
}: {
  roomId?: string
  communityBasePath?: string
  placeholder?: string
}) {
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  function searchUrl(q: string, autocomplete: boolean) {
    const params = new URLSearchParams({ q })
    if (roomId) params.set('roomId', roomId)
    if (autocomplete) params.set('autocomplete', '1')
    return `/api/community/search?${params.toString()}`
  }

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current)
    const q = query.trim()
    if (!q) {
      setSuggestions([])
      setOpen(false)
      return
    }
    timer.current = setTimeout(() => {
      setLoading(true)
      setError(null)
      fetch(searchUrl(q, true))
        .then((res) => {
          if (!res.ok) throw new Error('Search failed.')
          return res.json()
        })
        .then((data) => {
          setSuggestions(data.suggestions ?? [])
          setOpen(true)
        })
        .catch(() => setError('Search failed.'))
        .finally(() => setLoading(false))
    }, DEBOUNCE_MS)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, roomId])

  async function goToTitle(title: string) {
    setOpen(false)
    try {
      const res = await fetch(searchUrl(title, false))
      if (!res.ok) return
      const data = await res.json()
      const first = (data.results ?? [])[0]
      if (first) router.push(`${communityBasePath}/${first.roomId}`)
    } catch {
      // A failed follow-up navigation just leaves the search box as-is.
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    const target = suggestions[0]?.title ?? query.trim()
    if (target) goToTitle(target)
  }

  return (
    <div className="relative">
      <div className="flex items-center gap-2 bg-white rounded-xl border border-mv-plum/10 px-3 py-2">
        <Search className="w-4 h-4 text-mv-ink/40" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => suggestions.length > 0 && setOpen(true)}
          placeholder={placeholder}
          aria-label="Search the community"
          className="flex-1 text-sm bg-transparent outline-none placeholder:text-mv-ink/40"
        />
        {loading && <Loader2 className="w-4 h-4 animate-spin text-mv-ink/30" />}
        {query && !loading && (
          <button
            type="button"
            onClick={() => {
              setQuery('')
              setSuggestions([])
              setOpen(false)
            }}
            aria-label="Clear search"
          >
            <X className="w-4 h-4 text-mv-ink/30 hover:text-mv-ink/60" />
          </button>
        )}
      </div>
      {open && suggestions.length > 0 && (
        <div className="absolute z-20 mt-1 w-full bg-white rounded-xl border border-mv-plum/10 shadow-md overflow-hidden">
          {suggestions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => goToTitle(s.title ?? '')}
              className="block w-full text-left px-4 py-2 text-sm hover:bg-mv-mist-soft border-b border-mv-plum/5 last:border-b-0 text-mv-plum font-medium"
            >
              {s.title}
            </button>
          ))}
        </div>
      )}
      {open && !loading && !error && suggestions.length === 0 && query.trim() && (
        <div className="absolute z-20 mt-1 w-full bg-white rounded-xl border border-mv-plum/10 shadow-md px-4 py-3 text-sm text-mv-ink/50">
          No matches for &quot;{query}&quot;
        </div>
      )}
      {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
    </div>
  )
}

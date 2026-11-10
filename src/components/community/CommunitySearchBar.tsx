'use client'

import { useEffect, useId, useRef, useState } from 'react'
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
  const [active, setActive] = useState(-1)
  const listId = useId()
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

  // Reset the highlighted suggestion whenever the list changes.
  useEffect(() => setActive(-1), [suggestions])

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    const listOpen = open && suggestions.length > 0
    if (e.key === 'ArrowDown' && suggestions.length > 0) {
      e.preventDefault()
      setOpen(true)
      setActive((i) => (i + 1) % suggestions.length)
      return
    }
    if (e.key === 'ArrowUp' && listOpen) {
      e.preventDefault()
      setActive((i) => (i <= 0 ? suggestions.length - 1 : i - 1))
      return
    }
    if (e.key === 'Escape' && open) {
      e.preventDefault()
      setOpen(false)
      setActive(-1)
      return
    }
    if (e.key !== 'Enter') return
    const target = (listOpen && active >= 0 ? suggestions[active]?.title : null) ?? suggestions[0]?.title ?? query.trim()
    if (target) goToTitle(target)
  }

  return (
    <div className="relative">
      <div className="flex items-center gap-2 bg-white rounded-xl border border-mv-plum/10 px-3 py-2 focus-within:border-mv-plum/40 focus-within:ring-2 focus-within:ring-mv-plum/30">
        <Search className="w-4 h-4 text-mv-ink/65" aria-hidden="true" />
        <input
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open && suggestions.length > 0}
          aria-controls={listId}
          aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => suggestions.length > 0 && setOpen(true)}
          placeholder={placeholder}
          aria-label="Search the community"
          className="flex-1 min-w-0 py-1 text-sm bg-transparent outline-none placeholder:text-mv-ink/50"
        />
        {loading && <Loader2 className="w-4 h-4 animate-spin text-mv-ink/30" aria-label="Searching" />}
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
            <X className="w-4 h-4 text-mv-ink/65 hover:text-mv-ink" aria-hidden="true" />
          </button>
        )}
      </div>
      {open && suggestions.length > 0 && (
        <div id={listId} role="listbox" aria-label="Suggestions" className="absolute z-20 mt-1 w-full bg-white rounded-xl border border-mv-plum/10 shadow-md overflow-hidden">
          {suggestions.map((s, i) => (
            // Options are chosen with the keyboard from the input (aria-activedescendant);
            // the mouse handler is the pointer path.
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events
            <div
              key={s.id}
              id={`${listId}-${i}`}
              role="option"
              tabIndex={-1}
              aria-selected={i === active}
              // mousedown, not click: fires before the input blurs.
              onMouseDown={(e) => {
                e.preventDefault()
                goToTitle(s.title ?? '')
              }}
              onMouseEnter={() => setActive(i)}
              className={`block w-full cursor-pointer text-left px-4 py-3 text-sm hover:bg-mv-mist-soft border-b border-mv-plum/5 last:border-b-0 text-mv-plum font-medium ${
                i === active ? 'bg-mv-mist-soft' : ''
              }`}
            >
              {s.title}
            </div>
          ))}
        </div>
      )}
      {open && !loading && !error && suggestions.length === 0 && query.trim() && (
        <div role="status" className="absolute z-20 mt-1 w-full bg-white rounded-xl border border-mv-plum/10 shadow-md px-4 py-3 text-sm text-mv-ink/65">
          No matches for &quot;{query}&quot;
        </div>
      )}
      {error && <p role="alert" className="text-xs text-red-600 mt-1">{error}</p>}
    </div>
  )
}

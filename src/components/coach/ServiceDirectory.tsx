'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Search, Star } from 'lucide-react'

/**
 * The services view of /meet-your-coach (spec 5.4): every published coach
 * product, searchable and filterable across coaches. Each card opens the
 * product on its coach's storefront, where it is bought -- one record, two
 * surfaces. Search and filters run in the browser over what the server sent.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

export interface ServiceCard {
  id: string
  href: string
  title: string
  tagline: string | null
  category: string | null
  typeLabel: string
  coachName: string
  coachAvatar: string | null
  fromPrice: string | null
  rating: number
  ratingCount: number
  imageUrl: string | null
}

export function ServiceDirectory({ services }: { services: ServiceCard[] }) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<string | null>(null)

  const categories = useMemo(
    () => Array.from(new Set(services.map((s) => s.category).filter((c): c is string => Boolean(c)))).sort(),
    [services]
  )

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    return services.filter((s) => {
      const matchesQuery =
        !q ||
        s.title.toLowerCase().includes(q) ||
        (s.tagline ?? '').toLowerCase().includes(q) ||
        s.coachName.toLowerCase().includes(q) ||
        (s.category ?? '').toLowerCase().includes(q)
      return matchesQuery && (!category || s.category === category)
    })
  }, [services, query, category])

  const chip = (active: boolean) =>
    active
      ? 'text-xs font-semibold px-3 py-1.5 rounded-full bg-mv-plum text-white'
      : 'text-xs font-semibold px-3 py-1.5 rounded-full bg-white border border-mv-plum/15 text-mv-plum hover:border-mv-rose'

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="relative max-w-xl">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-mv-ink/35" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search services by name, coach or category"
          aria-label="Search services"
          className="w-full rounded-xl border border-mv-plum/15 bg-white pl-11 pr-4 py-3.5 text-sm text-mv-ink placeholder:text-mv-ink/40 focus:outline-none focus:ring-2 focus:ring-mv-rose/40 min-h-[48px]"
        />
      </div>

      {categories.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(category === null)} onClick={() => setCategory(null)}>
            All
          </button>
          {categories.map((c) => (
            <button key={c} type="button" className={chip(category === c)} onClick={() => setCategory(c)}>
              {c}
            </button>
          ))}
        </div>
      )}

      {services.length === 0 ? (
        <div className="rounded-2xl border border-mv-plum/10 bg-white p-12 text-center">
          <p className="text-sm text-mv-ink/65">No coach has published a service yet.</p>
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-2xl border border-mv-plum/10 bg-white p-12 text-center">
          <p className="text-sm text-mv-ink/65">No services match that search. Try a different word, or clear the filters.</p>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {results.map((s) => (
            <Link
              key={s.id}
              href={s.href}
              className="group overflow-hidden rounded-2xl border border-mv-plum/10 bg-white hover:border-mv-rose/50 hover:shadow-xl hover:shadow-mv-plum/5 transition-all"
            >
              <div className="h-36 bg-mv-mist overflow-hidden">
                {s.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- coach-uploaded media served by our own route
                  <img src={s.imageUrl} alt="" className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-500" />
                ) : null}
              </div>
              <div className="p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs text-mv-ink/65">
                  {s.coachAvatar ? (
                    // eslint-disable-next-line @next/next/no-img-element -- 20px coach-supplied avatar on any host
                    <img src={s.coachAvatar} alt="" className="h-5 w-5 rounded-full object-cover" />
                  ) : (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-mv-mist text-[11px] font-semibold text-mv-plum">
                      {s.coachName.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="truncate">{s.coachName}</span>
                  <span aria-hidden="true">&middot;</span>
                  <span className="truncate">{s.typeLabel}</span>
                </div>
                <p className="font-semibold text-mv-plum line-clamp-2">{s.title}</p>
                {s.tagline && <p className="text-sm text-mv-ink/65 line-clamp-2">{s.tagline}</p>}
                <div className="flex items-center justify-between pt-1 text-sm">
                  <span className="flex items-center gap-1 text-mv-ink/65">
                    {s.ratingCount > 0 ? (
                      <>
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                        {s.rating.toFixed(1)} ({s.ratingCount})
                      </>
                    ) : (
                      'New'
                    )}
                  </span>
                  <span className="font-semibold text-mv-plum">{s.fromPrice ? `From ${s.fromPrice}` : 'Enquire'}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

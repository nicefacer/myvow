'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Search, Star, Zap, ChevronRight, MapPin, Check, Users } from 'lucide-react'
import type { CoachListing } from '@/lib/coach-directory'
import { directoryRank } from '@/lib/coach-ranking'
import { sortForContext } from '@/lib/coach-boost-order'

/**
 * Coach marketplace UI.
 *
 * Data is fetched on the server and passed in, so this component only owns the
 * search and filter interaction.
 */
export function CoachDirectory({
  coaches,
  specialties,
  usingSamples,
  sideCard,
  basePath = '/coach/meet-your-coach',
  embedded = false,
}: {
  coaches: CoachListing[]
  specialties: string[]
  usingSamples: boolean
  /**
   * Optional CTA pinned to the top-right of the hero on large screens. Passed
   * in as a node so it can stay a server component and add no client JS.
   */
  sideCard?: React.ReactNode
  /** Where coach profile links point. Defaults to the public storefront. */
  basePath?: string
  /** Rendered inside a dashboard shell: drop the full-page min-height. */
  embedded?: boolean
}) {
  const [query, setQuery] = useState('')
  const [specialty, setSpecialty] = useState<string | null>(null)

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()

    const matched = coaches
      .filter((coach) => {
        const matchesQuery =
          q.length === 0 ||
          coach.name.toLowerCase().includes(q) ||
          coach.title.toLowerCase().includes(q) ||
          coach.specialties.some((s) => s.toLowerCase().includes(q))

        const matchesSpecialty = !specialty || coach.specialties.includes(specialty)
        return matchesQuery && matchesSpecialty
      })
      // Marketplace score order (Slice 24; rating when unscored), then the
      // boosts paid for THIS view lead it (spec 6.4): a search shows
      // SEARCH_RESULTS_TOP boosts first, a specialty filter CATEGORY_TOP, the
      // unfiltered directory DIRECTORY_TOP.
      .sort((a, b) => directoryRank(b) - directoryRank(a) || b.reviews - a.reviews)
    return sortForContext(matched, q ? 'search' : specialty ? 'category' : 'directory')
  }, [coaches, query, specialty])

  const chipClass = (active: boolean) =>
    active
      ? 'text-xs font-semibold px-3 py-1.5 rounded-full bg-mv-plum text-white transition'
      : 'text-xs font-semibold px-3 py-1.5 rounded-full bg-white border border-mv-plum/15 text-mv-plum hover:border-mv-rose transition'

  return (
    <div className={embedded ? 'bg-mv-mist-soft' : 'min-h-screen bg-mv-mist-soft'}>
      <section className="mv-gradient-mist border-b border-mv-plum/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
          {/*
            Two columns from lg up, so the hero grows to whichever side is
            taller. An absolutely positioned card would spill out of the
            section and cover the notice below it.
          */}
          <div
            className={
              sideCard
                ? 'grid gap-10 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start'
                : undefined
            }
          >
          <div>
          <h1 className="font-serif text-3xl sm:text-4xl md:text-5xl font-semibold text-mv-plum mb-4">
            Meet your coach
          </h1>
          <p className="text-mv-ink/70 max-w-2xl text-base sm:text-lg leading-relaxed">
            Trained counsellors and coaches who walk with couples through restoration — and who pick
            up when ChatRestore hands a case over.
          </p>

          <div className="relative mt-8 max-w-xl">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-mv-ink/35" />
            <input aria-label="Search coaches"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, focus, or speciality…"
              className="w-full rounded-xl border border-mv-plum/15 bg-white pl-11 pr-4 py-3.5 text-sm text-mv-ink placeholder:text-mv-ink/40 focus:outline-none focus:ring-2 focus:ring-mv-rose/40 focus:border-mv-rose/40 transition min-h-[48px]"
            />
          </div>

          <div className="flex flex-wrap gap-2 mt-4">
            <button type="button" onClick={() => setSpecialty(null)} className={chipClass(specialty === null)}>
              All
            </button>
            {specialties.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setSpecialty(item === specialty ? null : item)}
                className={chipClass(item === specialty)}
              >
                {item}
              </button>
            ))}
          </div>
          </div>

          {/* Top-right on desktop; stacks under the filters on mobile. */}
          {sideCard}
          </div>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
        {usingSamples && (
          <p className="text-xs text-mv-ink/65 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 mb-6">
            Showing sample coaches — no profiles have been published yet. Real coaches replace these
            as soon as a profile is published in the admin panel.
          </p>
        )}

        {coaches.length > 0 && (
          <p className="text-sm text-mv-ink/65 mb-6">
            {results.length} coach{results.length === 1 ? '' : 'es'}
            {specialty ? ` in ${specialty}` : ''}
          </p>
        )}

        {coaches.length === 0 ? (
          // Nothing published yet (production never shows sample coaches). A
          // calm note, not an error, and no invented date or number.
          <div className="rounded-2xl border border-mv-plum/10 bg-white p-12 text-center">
            <p className="text-sm text-mv-ink/65">
              We are onboarding our first coaches. No listings are available yet &mdash; please check
              back soon.
            </p>
          </div>
        ) : results.length === 0 ? (
          <div className="rounded-2xl border border-mv-plum/10 bg-white p-12 text-center">
            <p className="text-sm text-mv-ink/65">
              No coaches match that search. Try a different word, or clear the filters.
            </p>
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {results.map((coach, index) => (
              <Link
                key={coach.id}
                // The 1-based position in what the visitor saw, so the storefront
                // can record a SEARCH_CLICK at that position (spec 6.1).
                href={`${basePath}/${coach.handle}?pos=${index + 1}`}
                className="group relative rounded-2xl border border-mv-plum/10 bg-white overflow-hidden hover:border-mv-rose/50 hover:shadow-xl hover:shadow-mv-plum/5 transition-all"
              >
                {coach.isBoosted && (
                  <span className="absolute top-3 right-3 z-10 inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider px-2 py-1 rounded-full bg-mv-rose text-plum-950">
                    <Zap className="w-3 h-3" />
                    Featured
                  </span>
                )}

                <div className="h-24 bg-mv-blush relative overflow-hidden">
                  {coach.cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={coach.cover}
                      alt=""
                      className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-500"
                    />
                  ) : null}
                </div>

                <div className="p-5 pt-0">
                  <div className="-mt-8 mb-3">
                    {coach.avatar ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={coach.avatar}
                        alt=""
                        className="w-16 h-16 rounded-full object-cover border-4 border-white shadow-sm"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-full bg-mv-mist border-4 border-white shadow-sm flex items-center justify-center text-mv-plum font-serif text-xl font-bold">
                        {coach.name.charAt(0)}
                      </div>
                    )}
                  </div>

                  <h2 className="font-semibold text-mv-plum leading-tight">{coach.name}</h2>
                  <p className="text-xs text-mv-ink/65 mt-0.5">{coach.title}</p>

                  <div className="flex items-center gap-3 mt-3 text-xs">
                    {coach.reviews > 0 ? (
                      <>
                        <span className="flex items-center gap-1 text-mv-plum font-semibold">
                          <Star className="w-3.5 h-3.5 fill-mv-rose text-mv-rose-ink" />
                          {coach.rating.toFixed(1)}
                        </span>
                        <span className="text-mv-ink/65">{coach.reviews} reviews</span>
                      </>
                    ) : (
                      <span className="text-mv-ink/65">New to MyVow</span>
                    )}
                    <span className="ml-auto font-semibold text-mv-plum">{coach.price}</span>
                  </div>

                  <p className="flex items-center gap-1 text-xs text-mv-ink/65 mt-2">
                    <MapPin className="w-3.5 h-3.5" />
                    {coach.location}
                  </p>

                  <div className="flex flex-wrap gap-1.5 mt-4">
                    {coach.specialties.slice(0, 2).map((item) => (
                      <span key={item} className="text-[11px] px-2 py-0.5 rounded-full bg-mv-mist text-mv-plum/80">
                        {item}
                      </span>
                    ))}
                    {coach.specialties.length > 2 && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-mv-mist text-mv-plum/75">
                        +{coach.specialties.length - 2}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between mt-4 pt-4 border-t border-mv-plum/10">
                    {coach.acceptingClients ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-mv-leaf">
                        <Check className="w-3.5 h-3.5" />
                        Accepting clients
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-mv-ink/65">Waitlist only</span>
                    )}
                    <ChevronRight className="w-4 h-4 text-mv-ink/30 group-hover:text-mv-rose-ink transition-colors" />
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

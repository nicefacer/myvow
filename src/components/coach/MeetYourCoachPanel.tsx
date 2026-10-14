import Link from 'next/link'
import { CoachDirectory } from '@/components/coach/CoachDirectory'
import { ServiceDirectory, type ServiceCard } from '@/components/coach/ServiceDirectory'
import { getCoaches, specialtiesFrom } from '@/lib/coach-directory'
import { recordEvents } from '@/lib/coach-storefront/events'
import { listPublishedProducts } from '@/lib/coach-products/public'
import { formatPriceCents, fromPriceCents } from '@/lib/coach-products/pricing'
import { PRODUCT_TYPE_LABEL } from '@/lib/coach-products/enums'

/**
 * The "Meet your coach" marketplace listing, shared by the public storefront
 * (coach/(main)/meet-your-coach) and the client dashboard. `basePath` is where
 * the storefront is mounted, so coach links stay inside that tree.
 *
 * Two views of one marketplace (spec 5.4): coaches (the default) and services
 * -- every published product across coaches, each opening on its coach's
 * storefront. `?view=services` selects the second; no new route.
 */
export async function MeetYourCoachPanel({
  basePath = '/coach/meet-your-coach',
  embedded = false,
  sideCard,
  view = 'coaches',
}: {
  basePath?: string
  embedded?: boolean
  sideCard?: React.ReactNode
  view?: 'coaches' | 'services'
}) {
  const tabs = (
    <nav aria-label="Browse by" className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 flex gap-2">
      {(['coaches', 'services'] as const).map((v) => (
        <Link
          key={v}
          href={v === 'coaches' ? basePath : `${basePath}?view=services`}
          aria-current={v === view ? 'page' : undefined}
          className={`rounded-full px-4 py-1.5 text-sm font-semibold ${
            v === view ? 'bg-mv-plum text-white' : 'border border-mv-plum/15 bg-white text-mv-plum hover:border-mv-rose'
          }`}
        >
          {v === 'coaches' ? 'Coaches' : 'Services'}
        </Link>
      ))}
    </nav>
  )

  if (view === 'services') {
    const products = await listPublishedProducts()
    const services: ServiceCard[] = products.map((p) => {
      const from = fromPriceCents(p.packages)
      const currency = p.packages[0]?.currency ?? 'USD'
      const image = p.media[0]
      return {
        id: p.id,
        href: `${basePath}/${p.profile.handle}/${p.slug}`,
        title: p.title,
        tagline: p.tagline,
        category: p.category,
        typeLabel: PRODUCT_TYPE_LABEL[p.productType] ?? 'Service',
        coachName: p.profile.displayName,
        coachAvatar: p.profile.avatar,
        fromPrice: from !== null ? formatPriceCents(from, currency) : null,
        rating: p.ratingAverage,
        ratingCount: p.ratingCount,
        imageUrl: image ? `/api/media/objects/${image.mediaObjectId}` : null,
      }
    })
    return (
      <div className={embedded ? 'bg-mv-mist-soft' : 'min-h-screen bg-mv-mist-soft'}>
        {tabs}
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-mv-plum">Coaching services</h1>
          <p className="mt-2 text-mv-ink/70 max-w-2xl">
            Sessions, programmes and bundles from every coach on MyVow. Each opens on its coach&rsquo;s storefront,
            where you can read more, message the coach, and book.
          </p>
        </div>
        <ServiceDirectory services={services} />
      </div>
    )
  }

  const { coaches, usingSamples } = await getCoaches()

  // Spec 6.1: every published coach on this render gets a SEARCH_IMPRESSION at
  // her 1-based position. Samples are not coaches and are never recorded.
  // Best-effort: a failed write never blocks the directory.
  if (!usingSamples) {
    await recordEvents(
      coaches.map((coach, index) => ({ profileId: coach.id, kind: 'SEARCH_IMPRESSION' as const, position: index + 1 }))
    )
  }

  return (
    <>
      {tabs}
      <CoachDirectory
        coaches={coaches}
        specialties={specialtiesFrom(coaches)}
        usingSamples={usingSamples}
        sideCard={sideCard}
        basePath={basePath}
        embedded={embedded}
      />
    </>
  )
}

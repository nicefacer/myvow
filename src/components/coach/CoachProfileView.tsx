import Link from 'next/link'
import { notFound } from 'next/navigation'
import {
  ArrowLeft,
  Star,
  MapPin,
  Video,
  Users,
  Check,
  Quote,
  Calendar,
  Languages,
  Zap,
} from 'lucide-react'
import { getCoachByHandle, type CoachListing } from '@/lib/coach-directory'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { listPublicCourses } from '@/lib/course-builder/learning'
import { CourseCard } from '@/components/learn/CourseCard'
import { mainSiteHref } from '@/lib/site-urls'
import { formatCurrency } from '@/lib/utils'
import { getPublishedProductsForProfileId } from '@/lib/coach-products/public'
import { ProductStoreSection } from '@/components/coach/ProductStoreSection'
import { getPublishedCredentials } from '@/lib/coach-credentials/public'
import { CredentialsShowcase } from '@/components/coach/CredentialsShowcase'
import { StorefrontChat } from '@/components/coach/storefront/StorefrontChat'
import { BookSessionDialog } from '@/components/coach/BookSessionDialog'
import { resolveLayout, type SectionRow } from '@/lib/coach-storefront/layout'
import {
  readWorkRecord,
  workRecordIsEmpty,
  EMPTY_WORK,
  type CoachWorkRecord,
} from '@/lib/coach-storefront/work'
import type { SectionSettings } from '@/lib/coach-storefront/sections'
import { recordEvents } from '@/lib/coach-storefront/events'
import { withDisplayPrices } from '@/lib/shop/display'
import { StorefrontClickTracker } from '@/components/coach/storefront/StorefrontClickTracker'
import { CaptionedVideo } from '@/components/media/CaptionedVideo'

const SERVICE_ICON = {
  video: Video,
  'in-person': Users,
  async: Calendar,
} as const

type Coach = CoachListing
type Products = Awaited<ReturnType<typeof getPublishedProductsForProfileId>>
type Courses = Awaited<ReturnType<typeof listPublicCourses>>
type Credentials = Awaited<ReturnType<typeof getPublishedCredentials>>

/**
 * Every section but the banner sits in the same centred column. A section with
 * nothing to show returns null before reaching this -- all seven of the ones
 * that can be empty, SESSIONS and TESTIMONIALS included -- so an empty section
 * adds no gap and no empty box.
 */
function Frame({ children, className = 'mt-6' }: { children: React.ReactNode; className?: string }) {
  return <div className={`max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 ${className}`}>{children}</div>
}

/**
 * A coach's note for a section, when she wrote one.
 *
 * The editor collects a heading and a body for every kind, so a section that
 * ignores them persists the coach's words and silently discards them.
 */
function SectionBody({ settings }: { settings: SectionSettings }) {
  if (!settings.body) return null
  return (
    <p className="text-mv-ink/75 leading-relaxed whitespace-pre-line mb-5">{settings.body}</p>
  )
}

function BannerSection({ coach }: { coach: Coach; settings: SectionSettings }) {
  return (
    <div className="h-44 sm:h-56 relative overflow-hidden bg-mv-blush">
      {/* A coach with no cover yet must not get <img src="">, which the
          browser resolves against this page and draws as a broken image. */}
      {coach.cover ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={coach.cover} alt="" className="w-full h-full object-cover opacity-85" />
      ) : null}
      <div className="absolute inset-0 bg-gradient-to-t from-mv-plum/45 to-transparent" />
    </div>
  )
}

/**
 * The "All coaches" link and the identity card. When the card directly follows
 * the banner, the link floats over the cover and the card overlaps its lower
 * edge. Anywhere else there is no cover to float over, so the link is plain
 * text above the card and the card sits in the normal flow.
 */
function IdentitySection({
  coach,
  basePath,
  overlapsBanner,
}: {
  coach: Coach
  basePath: string
  overlapsBanner: boolean
  settings: SectionSettings
}) {
  return (
    <Frame className={overlapsBanner ? '' : 'mt-6'}>
      <Link
        href={basePath}
        className={`inline-flex items-center gap-1.5 text-sm transition relative z-10 ${
          overlapsBanner
            ? 'text-white/90 hover:text-white -mt-36 sm:-mt-44'
            : 'text-mv-ink/60 hover:text-mv-plum mb-3'
        }`}
      >
        <ArrowLeft className="w-4 h-4" />
        All coaches
      </Link>

      {/* Identity card */}
      <div className={`relative z-10 ${overlapsBanner ? 'mt-24 sm:mt-28 ' : ''}rounded-3xl border border-mv-plum/10 bg-white p-6 sm:p-8 shadow-sm`}>
        <div className="flex flex-col sm:flex-row sm:items-start gap-5">
          {coach.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={coach.avatar}
              alt=""
              className={`w-24 h-24 rounded-2xl object-cover border-4 border-white shadow-md ${overlapsBanner ? '-mt-16 sm:-mt-20 ' : ''}shrink-0`}
            />
          ) : (
            <div
              className={`w-24 h-24 rounded-2xl bg-mv-mist border-4 border-white shadow-md flex items-center justify-center font-serif text-3xl font-bold text-mv-plum ${overlapsBanner ? '-mt-16 sm:-mt-20 ' : ''}shrink-0`}
            >
              {coach.name.charAt(0)}
            </div>
          )}

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-mv-plum">
                {coach.name}
              </h1>
              {coach.isBoosted && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider px-2 py-1 rounded-full bg-mv-rose text-plum-950">
                  <Zap className="w-3 h-3" />
                  Featured
                </span>
              )}
            </div>
            <p className="text-sm text-mv-ink/65">{coach.title}</p>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-4 text-sm">
              <span className="flex items-center gap-1.5 font-semibold text-mv-plum">
                <Star className="w-4 h-4 fill-mv-rose text-mv-rose-ink" />
                {coach.rating.toFixed(1)}
                <span className="font-normal text-mv-ink/65">({coach.reviews} reviews)</span>
              </span>
              <span className="flex items-center gap-1.5 text-mv-ink/65">
                <MapPin className="w-4 h-4" />
                {coach.location}
              </span>
              <span className="flex items-center gap-1.5 text-mv-ink/65">
                <Languages className="w-4 h-4" />
                {coach.languages.join(', ')}
              </span>
            </div>
          </div>

          <div className="sm:text-right shrink-0">
            <p className="font-serif text-2xl font-semibold text-mv-plum">{coach.price}</p>
            <p className="text-xs text-mv-ink/65 mb-3">starting rate</p>
            {coach.acceptingClients ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-mv-leaf">
                <Check className="w-3.5 h-3.5" />
                Accepting clients
              </span>
            ) : (
              <span className="text-xs font-medium text-mv-ink/65">Waitlist only</span>
            )}
          </div>
        </div>
      </div>
    </Frame>
  )
}

function AboutSection({ coach, settings }: { coach: Coach; settings: SectionSettings }) {
  return (
    <Frame>
      <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
        <h2 className="font-serif text-xl font-semibold text-mv-plum mb-3">
          {settings.heading ?? 'About'}
        </h2>
        <SectionBody settings={settings} />
        <p className="text-mv-ink/75 leading-relaxed">{coach.about}</p>

        <div className="flex flex-wrap gap-2 mt-5">
          {coach.specialties.map((item) => (
            <span
              key={item}
              className="text-xs px-3 py-1 rounded-full bg-mv-mist text-mv-plum/80"
            >
              {item}
            </span>
          ))}
        </div>
      </section>
    </Frame>
  )
}

function ServicesSection({
  products,
  handle,
  basePath,
  settings,
  shopProducts,
}: {
  products: Products
  handle: string
  basePath: string
  settings: SectionSettings
  /** Slice 23: her digital products approved for the MyVow shop. */
  shopProducts: ShopListing[]
}) {
  if (products.length === 0 && shopProducts.length === 0) return null
  return (
    <Frame>
      {products.length > 0 && (
        <ProductStoreSection
          handle={handle}
          products={products}
          basePath={basePath}
          heading={settings.heading ?? undefined}
          body={settings.body ?? undefined}
        />
      )}
      {shopProducts.length > 0 && (
        <div className={products.length > 0 ? 'mt-8' : undefined}>
          <h2 className="font-serif text-xl font-semibold text-mv-plum">From the MyVow shop</h2>
          <p className="mt-1 text-sm text-mv-ink/65">Digital resources by this coach, bought through the MyVow shop.</p>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {shopProducts.map((p) => (
              <li key={p.slug}>
                <a
                  href={mainSiteHref(`/shop/${p.slug}`)}
                  data-track={`shop:${p.slug}`.toLowerCase().replace(/[^a-z0-9:_-]/g, '-').slice(0, 100)}
                  className="flex items-center justify-between gap-3 rounded-xl border border-mv-plum/10 bg-white px-4 py-3 hover:border-mv-rose/50"
                >
                  <span className="text-sm font-medium text-mv-plum">{p.name}</span>
                  <span className="shrink-0 text-sm text-mv-ink/70">{formatCurrency(p.displayPrice)}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Frame>
  )
}

type ShopListing = { name: string; slug: string; displayPrice: number }

function SessionsSection({
  coach,
  handle,
  basePath,
  settings,
}: {
  coach: Coach
  handle: string
  basePath: string
  settings: SectionSettings
}) {
  if (coach.services.length === 0) return null
  return (
    <Frame>
      <section className="rounded-2xl border border-mv-plum/10 bg-white p-6">
        <h2 className="font-serif text-lg font-semibold text-mv-plum mb-4">
          {settings.heading ?? 'Sessions'}
        </h2>
        <SectionBody settings={settings} />
        <div className="space-y-3">
          {coach.services.map((service) => {
            const Icon = SERVICE_ICON[service.type]
            return (
              <div
                key={service.id}
                className="rounded-xl border border-mv-plum/10 p-4 hover:border-mv-rose/50 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-mv-plum text-sm">{service.title}</p>
                    <p className="flex items-center gap-1.5 text-xs text-mv-ink/65 mt-1">
                      <Icon className="w-3.5 h-3.5" />
                      {service.duration}
                    </p>
                  </div>
                  <span className="font-semibold text-mv-plum text-sm shrink-0">
                    {service.price}
                  </span>
                </div>
              </div>
            )
          })}
        </div>

        <BookSessionDialog handle={handle} services={coach.services} basePath={basePath} />

        <p className="text-[11px] text-mv-ink/65 mt-3 text-center leading-relaxed">
          Coaches are independent practitioners. MyVow facilitates the introduction and
          handles payment.
        </p>
      </section>
    </Frame>
  )
}

function CoursesSection({
  courses,
  coach,
  settings,
}: {
  courses: Courses
  coach: Coach
  settings: SectionSettings
}) {
  if (courses.length === 0) return null
  return (
    <Frame>
      <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
        <h2 className="font-serif text-xl font-semibold text-mv-plum mb-5">
          {settings.heading ?? `Courses by ${coach.name}`}
        </h2>
        <SectionBody settings={settings} />
        <div className="grid gap-4 sm:grid-cols-2">
          {courses.map((c) => (
            <CourseCard key={c.id} course={c} href={mainSiteHref(`/learn/${c.slug}`)} />
          ))}
        </div>
      </section>
    </Frame>
  )
}

function CredentialsSection({
  credentials,
  settings,
}: {
  credentials: Credentials
  settings: SectionSettings
}) {
  if (credentials.length === 0) return null
  return (
    <Frame>
      <CredentialsShowcase
        credentials={credentials}
        heading={settings.heading ?? undefined}
        body={settings.body ?? undefined}
      />
    </Frame>
  )
}

/**
 * Current and completed work.
 *
 * COUNTS ONLY -- see lib/coach-storefront/work.ts. A public page naming who
 * she is working with, or when, discloses the client rather than the coach,
 * and the client never agreed to be on a shop window.
 *
 * Returns null when there is no work yet, which is the contract that let WORK
 * join the canonical fallback order without changing every published page.
 */
function WorkSection({ work, settings }: { work: CoachWorkRecord; settings: SectionSettings }) {
  if (workRecordIsEmpty(work)) return null
  const stats = [
    { value: work.inProgress, label: work.inProgress === 1 ? 'session in progress' : 'sessions in progress' },
    { value: work.completed, label: work.completed === 1 ? 'session completed' : 'sessions completed' },
    { value: work.clientsServed, label: work.clientsServed === 1 ? 'client served' : 'clients served' },
  ].filter((stat) => stat.value > 0)

  return (
    <Frame>
      <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
        <h2 className="font-semibold text-lg text-mv-plum">{settings.heading ?? 'My work'}</h2>
        <SectionBody settings={settings} />
        <dl className="mt-5 grid gap-4 sm:grid-cols-3">
          {stats.map((stat) => (
            <div key={stat.label} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{stat.label}</dt>
              <dd className="mt-1 text-2xl font-bold text-plum-950">{stat.value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </Frame>
  )
}

function TestimonialsSection({ coach, settings }: { coach: Coach; settings: SectionSettings }) {
  if (coach.testimonials.length === 0) return null
  return (
    <Frame>
      <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
        <h2 className="font-serif text-xl font-semibold text-mv-plum mb-5">
          {settings.heading ?? 'What couples say'}
        </h2>
        <SectionBody settings={settings} />
        <div className="space-y-5">
          {coach.testimonials.map((testimonial) => (
            <blockquote
              key={testimonial.id}
              className="border-l-2 border-mv-rose/60 pl-4 py-1"
            >
              {testimonial.videoMediaId && (
                <CaptionedVideo
                  controls
                  playsInline
                  preload="metadata"
                  aria-label={`Video testimonial from ${testimonial.author}`}
                  mediaId={testimonial.videoMediaId}
                  className="w-full rounded-xl bg-black mb-3 max-h-80"
                />
              )}
              <Quote className="w-4 h-4 text-mv-rose/60 mb-2" />
              <p className="text-mv-ink/75 leading-relaxed italic">{testimonial.text}</p>
              <footer className="text-sm text-mv-ink/65 mt-2">&mdash; {testimonial.author}</footer>
            </blockquote>
          ))}
        </div>
      </section>
    </Frame>
  )
}

/**
 * A coach-written block with no built-in content. Shows the coach's heading
 * and body, and nothing at all when neither is set -- an unwritten section must
 * not leave an empty box on the public page.
 */
function TextSection({ settings }: { settings: SectionSettings }) {
  if (!settings.heading && !settings.body) return null
  return (
    <Frame>
      <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
        {settings.heading && (
          <h2 className="font-serif text-xl font-semibold text-mv-plum mb-3">{settings.heading}</h2>
        )}
        {settings.body && (
          <p className="text-mv-ink/75 leading-relaxed whitespace-pre-line">{settings.body}</p>
        )}
      </section>
    </Frame>
  )
}

function FaqSection({ settings }: { settings: SectionSettings }) {
  return <TextSection settings={settings} />
}

/**
 * The enquiry box. Chat sits ahead of booking on purpose: it is how a coach
 * closes a client. Unlike the other text sections this one has content of its
 * own, so it renders even when the coach wrote no heading or body.
 */
function ContactCtaSection({
  settings,
  coach,
  signedIn,
  returnPath,
}: {
  settings: SectionSettings
  coach: Coach
  signedIn: boolean
  returnPath: string
}) {
  return (
    <Frame>
      <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
        {settings.heading && (
          <h2 className="font-serif text-xl font-semibold text-mv-plum mb-3">{settings.heading}</h2>
        )}
        <SectionBody settings={settings} />
        <StorefrontChat
          handle={coach.handle}
          coachName={coach.name}
          coachUserId={coach.userId}
          hasHeading={Boolean(settings.heading)}
          online={coach.online}
          responseMinutes={coach.responseMinutes}
          signedIn={signedIn}
          returnPath={returnPath}
        />
      </section>
    </Frame>
  )
}

/**
 * The coach profile page body, shared by the public storefront and the
 * client-dashboard "Meet your coach" marketplace. `basePath` is where the
 * storefront is mounted; `embedded` drops the full-page chrome for dashboards.
 */
export async function CoachProfileView({
  handle,
  basePath = '/coach/meet-your-coach',
  embedded = false,
  searchPosition = null,
}: {
  handle: string
  basePath?: string
  embedded?: boolean
  /** The directory position this visit came from (`?pos=`), if any. */
  searchPosition?: number | null
}) {
  const coach = await getCoachByHandle(handle)

  if (!coach) notFound()

  // The chatbox needs to know whether to show a composer or a sign-in CTA.
  // Read here, on the server: the browser never sees the session lookup.
  const session = await getServerSession(authOptions)
  const signedIn = Boolean(session?.user)

  // Courses this coach has published (Slice 11). Links are absolute: this page
  // is served on the coach subdomain, and courses live on the main site.
  const owner = await prisma.coachProfile.findFirst({ where: { handle, isPublished: true }, select: { id: true, userId: true } })
  const courses = owner ? await listPublicCourses({ coachUserId: owner.userId, limit: 6 }) : []
  const products = owner ? await getPublishedProductsForProfileId(owner.id) : []
  const credentials = owner ? await getPublishedCredentials(owner.id) : []
  // Slice 23 (spec 5.5): her approved shop products appear on her storefront
  // too -- one record, two surfaces -- and the buy happens in the shop.
  const shopProducts = owner
    ? (
        await withDisplayPrices(
          await prisma.product.findMany({
            where: { sellerUserId: owner.userId, status: 'PUBLISHED' },
            orderBy: { createdAt: 'desc' },
            take: 12,
            select: { name: true, slug: true, price: true, salePrice: true, isPhysical: true, shippingCents: true },
          })
        )
      ).map((p) => ({ name: p.name, slug: p.slug, displayPrice: p.displayPrice }))
    : []

  // Spec 6.1. Only a real published profile is recorded, and never the coach
  // looking at her own page -- that would inflate the numbers she reads.
  const viewerId = (session?.user as { id?: string } | undefined)?.id
  if (owner && viewerId !== owner.userId) {
    await recordEvents([
      { profileId: owner.id, kind: 'PROFILE_VIEW' },
      ...(searchPosition ? [{ profileId: owner.id, kind: 'SEARCH_CLICK' as const, position: searchPosition }] : []),
    ])
  }


  const sectionRows = owner
    ? await prisma.coachStorefrontSection.findMany({
        where: { profileId: owner.id },
        select: { kind: true, isVisible: true, sortOrder: true, settings: true },
      })
    : []
  const layout = resolveLayout(sectionRows as SectionRow[])

  // Read AFTER the layout, and only when a WORK section survived it: two
  // counts and a distinct scan are not worth paying for on every storefront
  // view when the coach has hidden the panel.
  const work =
    owner && layout.some((section) => section.kind === 'WORK')
      ? await readWorkRecord(owner.userId)
      : EMPTY_WORK

  // The identity card overlaps the cover only when it is the second section
  // and the banner the first. This is a deliberate single rule: asking whether
  // the banner is the nearest RENDERED section would mean hoisting the
  // emptiness checks of four sections out of their components, and the overlap
  // is a visual flourish -- one rule that is always true beats an expression
  // that is usually true. A coach who puts IDENTITY third loses the overlap and
  // gets a normal-flow card, which is the safe direction.
  const overlapsBanner = layout[0]?.kind === 'BANNER' && layout[1]?.kind === 'IDENTITY'

  return (
    <div
      className={`coach-storefront ${embedded ? 'bg-mv-mist-soft pb-16' : 'min-h-screen bg-mv-mist-soft pb-16'}`}
      data-storefront-theme={coach.theme}
    >
      {owner && viewerId !== owner.userId && <StorefrontClickTracker handle={handle} />}
      {layout.map(({ kind, settings }) => {
        switch (kind) {
          case 'BANNER':
            return <BannerSection key={kind} coach={coach} settings={settings} />
          case 'IDENTITY':
            return (
              <IdentitySection
                key={kind}
                coach={coach}
                basePath={basePath}
                overlapsBanner={overlapsBanner}
                settings={settings}
              />
            )
          case 'ABOUT':
            return <AboutSection key={kind} coach={coach} settings={settings} />
          case 'SERVICES':
            return (
              <ServicesSection key={kind} products={products} handle={handle} basePath={basePath} settings={settings} shopProducts={shopProducts} />
            )
          case 'SESSIONS':
            return <SessionsSection key={kind} coach={coach} handle={handle} basePath={basePath} settings={settings} />
          case 'COURSES':
            return <CoursesSection key={kind} courses={courses} coach={coach} settings={settings} />
          case 'WORK':
            return <WorkSection key={kind} work={work} settings={settings} />
          case 'CREDENTIALS':
            return <CredentialsSection key={kind} credentials={credentials} settings={settings} />
          case 'TESTIMONIALS':
            return <TestimonialsSection key={kind} coach={coach} settings={settings} />
          case 'FAQ':
            return <FaqSection key={kind} settings={settings} />
          case 'CONTACT_CTA':
            return (
              <ContactCtaSection
                key={kind}
                settings={settings}
                coach={coach}
                signedIn={signedIn}
                returnPath={`${basePath}/${coach.handle}`}
              />
            )
          default: {
            // A new kind must be a compile error, not an invisible section.
            const _never: never = kind
            return _never
          }
        }
      })}
    </div>
  )
}

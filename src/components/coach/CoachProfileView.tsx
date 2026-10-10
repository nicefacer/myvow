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
import { getCoachByHandle } from '@/lib/coach-directory'
import { prisma } from '@/lib/prisma'
import { listPublicCourses } from '@/lib/course-builder/learning'
import { CourseCard } from '@/components/learn/CourseCard'
import { mainSiteHref } from '@/lib/site-urls'
import { getPublishedProductsForProfileId } from '@/lib/coach-products/public'
import { ProductStoreSection } from '@/components/coach/ProductStoreSection'
import { getPublishedCredentials } from '@/lib/coach-credentials/public'
import { CredentialsShowcase } from '@/components/coach/CredentialsShowcase'
import { BookSessionDialog } from '@/components/coach/BookSessionDialog'

const SERVICE_ICON = {
  video: Video,
  'in-person': Users,
  async: Calendar,
} as const

/**
 * The coach profile page body, shared by the public storefront and the
 * client-dashboard "Meet your coach" marketplace. `basePath` is where the
 * storefront is mounted; `embedded` drops the full-page chrome for dashboards.
 */
export async function CoachProfileView({
  handle,
  basePath = '/coach/meet-your-coach',
  embedded = false,
}: {
  handle: string
  basePath?: string
  embedded?: boolean
}) {
  const coach = await getCoachByHandle(handle)

  if (!coach) notFound()

  // Courses this coach has published (Slice 11). Links are absolute: this page
  // is served on the coach subdomain, and courses live on the main site.
  const owner = await prisma.coachProfile.findFirst({ where: { handle, isPublished: true }, select: { id: true, userId: true } })
  const courses = owner ? await listPublicCourses({ coachUserId: owner.userId, limit: 6 }) : []
  const products = owner ? await getPublishedProductsForProfileId(owner.id) : []
  const credentials = owner ? await getPublishedCredentials(owner.id) : []

  return (
    <div className={embedded ? 'bg-mv-mist-soft pb-16' : 'min-h-screen bg-mv-mist-soft pb-16'}>
      {/* Cover */}
      <div className="h-44 sm:h-56 relative overflow-hidden bg-mv-blush">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={coach.cover} alt="" className="w-full h-full object-cover opacity-85" />
        <div className="absolute inset-0 bg-gradient-to-t from-mv-plum/45 to-transparent" />
      </div>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <Link
          href={basePath}
          className="inline-flex items-center gap-1.5 text-sm text-white/90 hover:text-white transition -mt-36 sm:-mt-44 relative z-10"
        >
          <ArrowLeft className="w-4 h-4" />
          All coaches
        </Link>

        {/* Identity card */}
        <div className="relative z-10 mt-24 sm:mt-28 rounded-3xl border border-mv-plum/10 bg-white p-6 sm:p-8 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-start gap-5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={coach.avatar}
              alt=""
              className="w-24 h-24 rounded-2xl object-cover border-4 border-white shadow-md -mt-16 sm:-mt-20 shrink-0"
            />

            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-mv-plum">
                  {coach.name}
                </h1>
                {coach.isBoosted && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-full bg-mv-rose text-plum-950">
                    <Zap className="w-3 h-3" />
                    Featured
                  </span>
                )}
              </div>
              <p className="text-sm text-mv-ink/60">{coach.title}</p>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-4 text-sm">
                <span className="flex items-center gap-1.5 font-semibold text-mv-plum">
                  <Star className="w-4 h-4 fill-mv-rose text-mv-rose" />
                  {coach.rating.toFixed(1)}
                  <span className="font-normal text-mv-ink/45">({coach.reviews} reviews)</span>
                </span>
                <span className="flex items-center gap-1.5 text-mv-ink/60">
                  <MapPin className="w-4 h-4" />
                  {coach.location}
                </span>
                <span className="flex items-center gap-1.5 text-mv-ink/60">
                  <Languages className="w-4 h-4" />
                  {coach.languages.join(', ')}
                </span>
              </div>
            </div>

            <div className="sm:text-right shrink-0">
              <p className="font-serif text-2xl font-semibold text-mv-plum">{coach.price}</p>
              <p className="text-xs text-mv-ink/45 mb-3">starting rate</p>
              {coach.acceptingClients ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-mv-leaf">
                  <Check className="w-3.5 h-3.5" />
                  Accepting clients
                </span>
              ) : (
                <span className="text-xs font-medium text-mv-ink/40">Waitlist only</span>
              )}
            </div>
          </div>
        </div>

        <div className="grid lg:grid-cols-3 gap-6 mt-6">
          {/* Left: about + testimonials */}
          <div className="lg:col-span-2 space-y-6">
            <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
              <h2 className="font-serif text-xl font-semibold text-mv-plum mb-3">About</h2>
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

            {products.length > 0 && (
              <ProductStoreSection handle={handle} products={products} basePath={basePath} />
            )}

            {credentials.length > 0 && <CredentialsShowcase credentials={credentials} />}

            <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
              <h2 className="font-serif text-xl font-semibold text-mv-plum mb-5">
                What couples say
              </h2>
              <div className="space-y-5">
                {coach.testimonials.map((testimonial) => (
                  <blockquote
                    key={testimonial.id}
                    className="border-l-2 border-mv-rose/60 pl-4 py-1"
                  >
                    {testimonial.videoMediaId && (
                      <video
                        controls
                        playsInline
                        preload="metadata"
                        aria-label={`Video testimonial from ${testimonial.author}`}
                        src={'/api/media/objects/' + testimonial.videoMediaId}
                        className="w-full rounded-xl bg-black mb-3 max-h-80"
                      />
                    )}
                    <Quote className="w-4 h-4 text-mv-rose/60 mb-2" />
                    <p className="text-mv-ink/75 leading-relaxed italic">{testimonial.text}</p>
                    <footer className="text-sm text-mv-ink/45 mt-2">— {testimonial.author}</footer>
                  </blockquote>
                ))}
              </div>
            </section>

            {courses.length > 0 && (
              <section className="rounded-2xl border border-mv-plum/10 bg-white p-6 sm:p-7">
                <h2 className="font-serif text-xl font-semibold text-mv-plum mb-5">Courses by {coach.name}</h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  {courses.map((c) => (
                    <CourseCard key={c.id} course={c} href={mainSiteHref(`/learn/${c.slug}`)} />
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Right: services */}
          <aside className="space-y-6">
            <section className="rounded-2xl border border-mv-plum/10 bg-white p-6">
              <h2 className="font-serif text-lg font-semibold text-mv-plum mb-4">Sessions</h2>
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
                          <p className="flex items-center gap-1.5 text-xs text-mv-ink/50 mt-1">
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

              <p className="text-[11px] text-mv-ink/40 mt-3 text-center leading-relaxed">
                Coaches are independent practitioners. MyVow facilitates the introduction and
                handles payment.
              </p>
            </section>
          </aside>
        </div>
      </div>
    </div>
  )
}

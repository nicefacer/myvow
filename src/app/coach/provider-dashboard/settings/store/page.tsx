import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import {
  Award,
  CalendarCheck,
  ExternalLink,
  MessageSquare,
  Package,
  Star,
  UserRound,
} from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { readStorefront } from '@/lib/coach-storefront/store'
import { listServices } from '@/lib/coach-storefront/services'
import { readWorkRecord } from '@/lib/coach-storefront/work'
import { listProducts, resolveOwnerProfile } from '@/lib/coach-products/products'
import { StorefrontEditor } from '@/components/coach/storefront/StorefrontEditor'
import { coachSiteHref } from '@/lib/site-urls'

export const metadata: Metadata = { title: 'Set your store | MyVow Coach' }
export const dynamic = 'force-dynamic'

/**
 * Set your store.
 *
 * The coach's front store IS her profile on Meet your coach, and this is where
 * she crafts it: the editor that arranges and writes every section, plus a
 * readout of each thing that section pulls in and where to go to change it.
 *
 * The readout is the point. The storefront draws from six places -- services,
 * session cards, digital products, reviews, credentials, and her booking
 * schedule -- and before this page a coach had to already know that to find
 * out why a section of her own page was empty. Each panel below says what the
 * section will show and links to the page that fills it.
 *
 * Nothing here duplicates those editors. A second place to edit services
 * would be a second place for them to disagree.
 */
export default async function SetYourStorePage() {
  const user = await requireUser('/auth/o/login')
  const profile = await resolveOwnerProfile(user.id)

  // Storefronts belong to coaches. Staff and admins reaching this URL get a
  // 404 rather than an empty editor that appears broken.
  if (!profile) notFound()

  const [storefront, services, products, work, credentials, testimonials, handleRow] =
    await Promise.all([
      readStorefront(profile.id),
      listServices(profile.id),
      listProducts(profile.id),
      readWorkRecord(user.id),
      prisma.coachCredential.count({ where: { profileId: profile.id, isPublished: true } }),
      prisma.coachTestimonial.count({ where: { profileId: profile.id, isPublished: true } }),
      prisma.coachProfile.findUnique({ where: { id: profile.id }, select: { handle: true } }),
    ])

  if (!storefront.profile) notFound()

  const handle = handleRow?.handle ?? null
  const published = storefront.profile.isPublished

  const panels = [
    {
      icon: Package,
      title: 'What you offer',
      body:
        products.length === 0
          ? 'No products yet. The Services section of your store stays hidden until you add one.'
          : `${products.length} product${products.length === 1 ? '' : 's'} will show in the Services section.`,
      href: '/coach/provider-dashboard/pricing',
      cta: 'My Services',
    },
    {
      icon: CalendarCheck,
      title: 'Your session cards and booking',
      body:
        services.length === 0
          ? 'No session cards yet. Clients cannot request a time until you add one and open some availability.'
          : `${services.length} session card${services.length === 1 ? '' : 's'}. Clients book against the availability on your schedule.`,
      href: '/coach/provider-dashboard/schedule',
      cta: 'My Schedule',
    },
    {
      icon: Award,
      title: 'Education and certifications',
      body:
        credentials === 0
          ? 'No published credentials yet, so the Credentials section stays hidden.'
          : `${credentials} published credential${credentials === 1 ? '' : 's'}.`,
      href: '/coach/provider-dashboard/training',
      cta: 'My Trainings',
    },
    {
      icon: Star,
      title: 'Your reviews',
      body:
        testimonials === 0
          ? 'No published testimonials yet. These come from clients after a session, not from you.'
          : `${testimonials} published testimonial${testimonials === 1 ? '' : 's'}.`,
      href: '/coach/provider-dashboard/bookings',
      cta: 'My Bookings',
    },
    {
      icon: UserRound,
      title: 'Current and completed work',
      body:
        work.inProgress === 0 && work.completed === 0
          ? 'Nothing yet. This section appears once you have a session booked or finished.'
          : `${work.inProgress} in progress, ${work.completed} completed, ${work.clientsServed} client${work.clientsServed === 1 ? '' : 's'} served. Counts only -- never a client name.`,
      href: '/coach/provider-dashboard/bookings',
      cta: 'My Bookings',
    },
    {
      icon: MessageSquare,
      title: 'Messages from your store',
      body: 'Visitors can message you from your storefront. Replies go through your inbox.',
      href: '/coach/provider-dashboard/messages',
      cta: 'Messages',
    },
  ]

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-gray-900">Set your store</h1>
        <p className="mt-1 max-w-2xl text-sm text-gray-500">
          Your front store is your profile on Meet your coach &mdash; what someone looking for a
          coach sees. Arrange the sections, write your own words for each, and publish when it
          reads the way you want.
        </p>
        {handle && published && (
          <Link
            href={coachSiteHref(`/meet-your-coach/${handle}`)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-plum-700 hover:text-plum-900"
          >
            See your store as a visitor does <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        )}
        {!published && (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Your store is not published yet, so nobody can find it. Publish it from the editor
            below when you are ready.
          </p>
        )}
      </div>

      <StorefrontEditor
        initialProfile={storefront.profile}
        initialSections={storefront.sections}
        initialServices={services}
        handle={handle}
        profileId={profile.id}
      />

      <section>
        <h2 className="font-semibold text-lg text-mv-plum">Where each section gets its content</h2>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Your store pulls from the rest of your dashboard. A section with nothing to show stays
          hidden rather than rendering an empty box, so this is how you find out why one is
          missing.
        </p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {panels.map((panel) => (
            <div
              key={panel.title}
              className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5"
            >
              <div className="mb-2 flex items-center gap-2">
                <panel.icon className="h-4 w-4 text-mv-rose-ink" />
                <h3 className="font-semibold text-slate-900">{panel.title}</h3>
              </div>
              <p className="flex-1 text-sm text-slate-500">{panel.body}</p>
              <Link
                href={panel.href}
                className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-plum-700 hover:text-plum-900"
              >
                {panel.cta} &rarr;
              </Link>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

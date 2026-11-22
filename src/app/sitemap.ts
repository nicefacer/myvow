import type { MetadataRoute } from 'next'
import { prisma } from '@/lib/prisma'
import { COMPANY, companyUrl } from '@/lib/company'
import { sampleEventsByDate } from '@/lib/events-directory'
import { listPublicCourses } from '@/lib/course-builder/learning'
import { LIVE_EVENT_STATUSES } from '@/lib/events/public-event'
import { INDEXABLE_PRODUCT_STATUSES } from '@/lib/shop/public-product'
import { HELP_CATEGORIES } from '@/lib/help'

/**
 * /sitemap.xml -- the public marketing, programme and legal pages.
 *
 * The blog already had `/blog/sitemap.xml`, and its header explained why it
 * stopped there: inventing a site-wide sitemap would mean "quietly declaring
 * which of a few hundred routes are canonical". That was the right call while
 * nothing else on the site declared a canonical URL. It is no longer the
 * situation -- every page listed below now names its own canonical through
 * `pageMetadata`, so this file is not deciding anything new. It repeats
 * declarations the pages themselves make.
 *
 * The consequence of having no site-wide sitemap was that discovery of the
 * marketing pages depended entirely on internal links being crawlable, and
 * several of the pages that matter most commercially -- /shop, /events,
 * /ambassador -- are client components whose content arrives after a fetch. A
 * crawler that does not run scripts saw filter buttons and no links. Those
 * pages are reachable from the header and footer, so Google would get there
 * eventually; "eventually" is the opposite of the brief.
 *
 * Scope rules:
 *
 * - Only pages a signed-out visitor can read in full. Nothing behind a login,
 *   no cart, no token page -- those are disallowed in robots.ts and listing
 *   them here would contradict it.
 * - Only this origin. The ChatRestore subdomain serves its own tree and the
 *   shared legal paths canonicalise back to here, so one sitemap on the main
 *   origin is the whole public surface.
 * - A database that cannot be reached degrades to the static pages plus the
 *   sample event library, the same contract the blog sitemap uses. A sitemap
 *   is allowed to be incomplete; it is not allowed to 500 and teach a crawler
 *   to stop asking.
 *
 * `priority` is a hint many crawlers ignore outright. It is set here only to
 * separate three honest tiers -- the homepage, the pages that convert, and the
 * reference material nobody searches for by name.
 */

type Entry = MetadataRoute.Sitemap[number]

/** Pages whose content is authored in the repository and changes rarely. */
const STATIC_PAGES: { path: string; priority: number; changeFrequency: Entry['changeFrequency'] }[] =
  [
    // The homepage and the primary conversion paths.
    { path: '/', priority: 1.0, changeFrequency: 'weekly' },
    { path: '/about', priority: 0.9, changeFrequency: 'monthly' },
    { path: '/programs', priority: 0.9, changeFrequency: 'monthly' },
    // NOTE: /chatrestore is deliberately absent. It is a permanentRedirect to
    // the ChatRestore subdomain, and a sitemap entry that answers 308 is a
    // soft error in Search Console -- the destination is that subdomain's own
    // to declare, not this origin's.
    { path: '/church', priority: 0.8, changeFrequency: 'monthly' },
    { path: '/learn', priority: 0.8, changeFrequency: 'weekly' },
    { path: '/events', priority: 0.8, changeFrequency: 'daily' },
    { path: '/shop', priority: 0.8, changeFrequency: 'weekly' },
    { path: '/community', priority: 0.7, changeFrequency: 'weekly' },
    { path: '/groups/directory', priority: 0.7, changeFrequency: 'weekly' },
    { path: '/ambassador', priority: 0.7, changeFrequency: 'monthly' },
    { path: '/contact', priority: 0.7, changeFrequency: 'yearly' },
    { path: '/help', priority: 0.7, changeFrequency: 'weekly' },
    { path: '/help/contact', priority: 0.6, changeFrequency: 'monthly' },
    { path: '/register', priority: 0.7, changeFrequency: 'yearly' },
    { path: '/statement-of-faith', priority: 0.6, changeFrequency: 'yearly' },

    // Trust and reference material. Worth indexing -- people search for a
    // company's refund policy and its AI stance by name -- but these are not
    // the pages the site is trying to rank.
    { path: '/legal', priority: 0.4, changeFrequency: 'monthly' },
    { path: '/terms', priority: 0.3, changeFrequency: 'yearly' },
    { path: '/site-terms', priority: 0.3, changeFrequency: 'yearly' },
    { path: '/consumer-terms', priority: 0.3, changeFrequency: 'yearly' },
    { path: '/commercial-terms', priority: 0.3, changeFrequency: 'yearly' },
    { path: '/k12-terms', priority: 0.3, changeFrequency: 'yearly' },
    { path: '/k12-dpa', priority: 0.3, changeFrequency: 'yearly' },
    { path: '/privacy', priority: 0.4, changeFrequency: 'yearly' },
    { path: '/privacy-notice', priority: 0.4, changeFrequency: 'yearly' },
    { path: '/npp', priority: 0.3, changeFrequency: 'yearly' },
    { path: '/license', priority: 0.3, changeFrequency: 'yearly' },
    { path: '/usage-policy', priority: 0.3, changeFrequency: 'yearly' },
    { path: '/responsible-ai', priority: 0.4, changeFrequency: 'yearly' },
    { path: '/responsible-disclosure', priority: 0.3, changeFrequency: 'yearly' },
    { path: '/refund', priority: 0.3, changeFrequency: 'yearly' },
    { path: '/cookie-preferences', priority: 0.2, changeFrequency: 'yearly' },
  ]

/**
 * Published events, newest first. Falls back to the sample library.
 *
 * `createdAt` is the lastModified, because the Event model has no updatedAt
 * column. It understates how fresh an edited event is, which is the safe
 * direction to be wrong in: a crawler may re-check sooner than the date
 * suggests, but it will not skip a page because we claimed a change that never
 * happened.
 */
async function eventEntries(now: Date): Promise<Entry[]> {
  const live = await prisma.event
    .findMany({
      // The same statuses the event page treats as indexable, from one list.
      where: { status: { in: [...LIVE_EVENT_STATUSES] } },
      select: { slug: true, createdAt: true },
      orderBy: { startDate: 'desc' },
      take: 500,
    })
    .catch(() => [] as { slug: string; createdAt: Date }[])

  if (live.length > 0) {
    return live.map((event) => ({
      url: companyUrl(`/events/${event.slug}`),
      lastModified: event.createdAt,
      changeFrequency: 'weekly' as const,
      priority: 0.6,
    }))
  }

  return sampleEventsByDate().map((event) => ({
    url: companyUrl(`/events/${event.slug}`),
    lastModified: now,
    changeFrequency: 'weekly' as const,
    priority: 0.6,
  }))
}

/** Products on sale. A draft or archived product has no public page. */
async function productEntries(): Promise<Entry[]> {
  const products = await prisma.product
    .findMany({
      // The same statuses the product page treats as indexable.
      where: { status: { in: [...INDEXABLE_PRODUCT_STATUSES] } },
      select: { slug: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
      take: 500,
    })
    .catch(() => [] as { slug: string; updatedAt: Date }[])

  return products.map((product) => ({
    url: companyUrl(`/shop/${product.slug}`),
    lastModified: product.updatedAt,
    changeFrequency: 'weekly' as const,
    priority: 0.6,
  }))
}

/**
 * Courses with a public landing page.
 *
 * Goes through `listPublicCourses` rather than querying `coachCourse` here,
 * because "public" is a three-part condition -- PUBLIC visibility, a live
 * release, not archived -- and a second copy of it in this file would be a
 * second thing to get wrong. A course listed here but rejected by
 * `publicCourseBySlug` is a sitemap entry that 404s.
 *
 * `lastModified` is the crawl time. The listing type does not carry a row
 * timestamp, and a made-up date is worse than a true-but-coarse one.
 */
async function courseEntries(now: Date): Promise<Entry[]> {
  const courses = await listPublicCourses({ limit: 100 }).catch(() => [])

  return courses.map((course) => ({
    url: companyUrl(`/learn/${course.slug}`),
    lastModified: now,
    changeFrequency: 'monthly' as const,
    priority: 0.6,
  }))
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date()

  const statics: Entry[] = STATIC_PAGES.map((page) => ({
    url: companyUrl(page.path),
    lastModified: now,
    changeFrequency: page.changeFrequency,
    priority: page.priority,
  }))

  // The blog roll is listed here so a crawler that only reads this file still
  // finds its way to /blog/sitemap.xml's territory; the articles themselves
  // stay in that sitemap.
  const blogIndex: Entry = {
    url: `${COMPANY.siteOrigin}/blog`,
    lastModified: now,
    changeFrequency: 'weekly',
    priority: 0.9,
  }

  const [events, products, courses] = await Promise.all([
    eventEntries(now),
    productEntries(),
    courseEntries(now),
  ])

  // The Myvow Help Center: every topic and article. Authored in the
  // repository (src/lib/help), so the list needs no database.
  const help: Entry[] = HELP_CATEGORIES.flatMap((category) => [
    { url: companyUrl(`/help/${category.slug}`), lastModified: now, changeFrequency: 'monthly' as const, priority: 0.5 },
    ...category.articles.map((article) => ({
      url: companyUrl(`/help/${category.slug}/${article.slug}`),
      lastModified: now,
      changeFrequency: 'monthly' as const,
      priority: 0.5,
    })),
  ])

  return [...statics, blogIndex, ...help, ...events, ...products, ...courses]
}

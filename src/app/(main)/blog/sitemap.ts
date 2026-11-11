import type { MetadataRoute } from 'next'
import { prisma } from '@/lib/prisma'
import { COMPANY } from '@/lib/company'
import { samplePostsByDate } from '@/lib/blog-directory'

/**
 * /blog/sitemap.xml -- every article and video page, for crawlers that do not
 * run JavaScript.
 *
 * This exists because the blog roll itself is a client component: the card
 * links appear after a fetch, so a crawler that does not execute scripts sees
 * the filter buttons and no articles. Google would still find them; the
 * answer-engine crawlers that matter for being cited frequently would not.
 * The article pages themselves are fully server-rendered -- this is only how
 * they get discovered.
 *
 * Scoped to the blog on purpose. There is no site-wide sitemap in this
 * repository, and inventing one here would mean quietly declaring which of a
 * few hundred routes are canonical. A sitemap does not have to be exhaustive
 * to be valid, and this one is honest about what it covers.
 *
 * Published database posts take precedence over the sample library, the same
 * contract the roll, the homepage band and the article page already use.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const index = {
    url: `${COMPANY.siteOrigin}/blog`,
    lastModified: new Date(),
    changeFrequency: 'weekly' as const,
    priority: 0.9,
  }

  let live: { slug: string; publishedAt: Date | null; updatedAt: Date }[] = []
  try {
    live = await prisma.blogPost.findMany({
      where: { status: 'PUBLISHED', audience: 'PUBLIC', groupOnly: false },
      select: { slug: true, publishedAt: true, updatedAt: true },
      orderBy: { publishedAt: 'desc' },
      take: 1000,
    })
  } catch {
    // No database reachable -- the sample library still has URLs worth listing.
  }

  const entries =
    live.length > 0
      ? live.map((post) => ({
          url: `${COMPANY.siteOrigin}/blog/${post.slug}`,
          lastModified: post.updatedAt ?? post.publishedAt ?? new Date(),
          changeFrequency: 'monthly' as const,
          priority: 0.7,
        }))
      : samplePostsByDate().map((post) => ({
          url: `${COMPANY.siteOrigin}/blog/${post.slug}`,
          lastModified: new Date(post.publishedAt),
          changeFrequency: 'monthly' as const,
          priority: 0.7,
        }))

  return [index, ...entries]
}

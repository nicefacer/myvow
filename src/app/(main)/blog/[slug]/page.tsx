import { cache } from 'react'
import { headers } from 'next/headers'
import type { Metadata } from 'next'
import { prisma } from '@/lib/prisma'
import { findSamplePost, isVideoPost, type DisplayPost } from '@/lib/blog-directory'
import { ARTICLE_BODIES, videoArticleBody, type ArticleBody } from '@/lib/blog-articles'
import { blogPostJsonLd, blogPostMetadata, type SeoPost } from '@/lib/blog-seo'
import { JsonLd } from '@/components/blog/JsonLd'
import { SampleArticle } from '@/components/blog/SampleArticle'
import { LivePostReader } from '@/components/blog/live-post-reader'

/**
 * One blog article.
 *
 * A server component now, where it used to be a client component that fetched
 * the post after hydration. That change is the whole SEO story on this route:
 * the title, the body, the FAQ and the structured data are in the HTML of the
 * first response, so a crawler or an answer engine that does not run
 * JavaScript sees the article rather than the word "Loading".
 *
 * Two kinds of article arrive here and the precedence matters:
 *
 * 1. A PUBLISHED DATABASE POST always wins. It is handed to
 *    <LivePostReader>, the old client component, which keeps the view
 *    counter, the comment list and the comment box.
 * 2. Otherwise one of the sample articles in src/lib/blog-directory.ts is
 *    rendered from src/lib/blog-articles.ts -- the same fallback contract the
 *    /blog roll and the homepage band already use, so the three never
 *    disagree about what exists.
 *
 * A slug that is neither still falls through to the live reader, which shows
 * its own "Post Not Found" state. That path is also what runs when the
 * database is unreachable, so a dropped connection degrades to the sample
 * library instead of a 500.
 */

/** The fields metadata and rendering need. `cache` so one request reads once. */
const livePost = cache(async (slug: string) => {
  try {
    return await prisma.blogPost.findFirst({
      where: { slug, status: 'PUBLISHED', audience: 'PUBLIC', groupOnly: false },
      select: {
        title: true,
        slug: true,
        excerpt: true,
        featuredImage: true,
        categories: true,
        tags: true,
        publishedAt: true,
        createdAt: true,
        metaTitle: true,
        metaDescription: true,
        author: { select: { displayName: true } },
      },
    })
  } catch {
    // No database in this environment. The sample library still renders.
    return null
  }
})

/** A sample post plus its body, or null if this slug is not a sample. */
function sampleArticle(slug: string): { post: DisplayPost; body: ArticleBody } | null {
  const post = findSamplePost(slug)
  if (!post) return null

  const body = isVideoPost(post)
    ? videoArticleBody(post.title, post.relatedSlugs ?? [])
    : ARTICLE_BODIES[post.slug]

  return body ? { post, body } : null
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params

  const live = await livePost(slug)
  if (live) {
    const seo: SeoPost = {
      title: live.metaTitle ?? live.title,
      slug: live.slug,
      excerpt: live.metaDescription ?? live.excerpt,
      featuredImage: live.featuredImage,
      categories: live.categories,
      tags: live.tags,
      publishedAt: (live.publishedAt ?? live.createdAt).toISOString(),
      author: { displayName: live.author?.displayName ?? null },
    }
    return blogPostMetadata(seo)
  }

  const sample = sampleArticle(slug)
  if (sample) return blogPostMetadata(sample.post, sample.body)

  return { title: 'Post not found | MyVow', robots: { index: false, follow: true } }
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params

  const live = await livePost(slug)
  if (live) return <LivePostReader slug={slug} />

  const sample = sampleArticle(slug)
  if (!sample) return <LivePostReader slug={slug} />

  // The CSP has no 'unsafe-inline' for scripts, so the JSON-LD block is
  // nonced with the per-request nonce the middleware sets.
  const nonce = (await headers()).get('x-nonce') ?? undefined

  return (
    <>
      <JsonLd data={blogPostJsonLd(sample.post, sample.body)} nonce={nonce} />
      <SampleArticle post={sample.post} body={sample.body} />
    </>
  )
}

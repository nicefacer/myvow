/**
 * Metadata and structured data for one blog article.
 *
 * Two jobs:
 *
 * 1. CLASSIC SEO -- a title, a meta description, a canonical URL and Open
 *    Graph/Twitter cards, built from the article itself so a published page
 *    cannot disagree with the card that shares it.
 *
 * 2. BEING CITED -- the JSON-LD graph below is what tells a search engine and
 *    an answer engine (Google AI Overviews, ChatGPT, Perplexity, Claude) what
 *    this page is, who wrote it, when, which question it answers, and -- for
 *    a video -- that the video can be watched here. Answer engines reliably
 *    quote a page that states its claim plainly and marks up the question it
 *    answers; they skip a page that buries it.
 *
 * Both are built from the same two objects (the directory entry and the
 * article body), so there is no second place to update when an article is
 * edited.
 *
 * The emitted <script type="application/ld+json"> is nonced. Under this app's
 * CSP, script-src uses 'strict-dynamic' and no 'unsafe-inline', so an un-nonced
 * inline script -- even a non-executable JSON-LD one -- is a policy violation
 * in the browser. The page reads the nonce from the request header the
 * middleware sets and passes it in.
 */
import type { Metadata } from 'next'
import { COMPANY } from '@/lib/company'
import type { ArticleBody, ArticleFaq } from '@/lib/blog-articles'

/** What the SEO layer needs to know about a post, from samples or from a row. */
export interface SeoPost {
  title: string
  slug: string
  excerpt: string
  featuredImage: string | null
  categories: string
  tags: string
  publishedAt: string
  author: { displayName: string | null }
  youtubeId?: string | null
}

export function blogPostUrl(slug: string): string {
  return `${COMPANY.siteOrigin}/blog/${slug}`
}

/** Comma-separated columns to a clean array. */
export function splitList(value: string | null | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

/**
 * The page's <head>.
 *
 * `description` prefers the article's own meta description, falls back to the
 * excerpt, and is never left to the layout -- a blog page that inherits the
 * site description is a page that ranks for nothing in particular.
 */
export function blogPostMetadata(post: SeoPost, body?: ArticleBody): Metadata {
  const url = blogPostUrl(post.slug)
  const description = (body?.metaDescription ?? post.excerpt ?? '').slice(0, 300)
  const images = post.featuredImage ? [post.featuredImage] : undefined
  const isVideo = Boolean(post.youtubeId)

  return {
    title: `${post.title} | MyVow`,
    description,
    keywords: [...splitList(post.categories), ...splitList(post.tags)],
    authors: post.author?.displayName ? [{ name: post.author.displayName }] : undefined,
    alternates: { canonical: url },
    openGraph: {
      type: 'article',
      url,
      siteName: 'MyVow',
      title: post.title,
      description,
      images,
      publishedTime: post.publishedAt,
      authors: post.author?.displayName ? [post.author.displayName] : undefined,
    },
    twitter: {
      card: isVideo ? 'player' : 'summary_large_image',
      title: post.title,
      description,
      images,
    },
  }
}

/**
 * The JSON-LD graph for an article page.
 *
 * One `@graph` rather than three separate script tags: the nodes cross-
 * reference each other by @id (the article is `isPartOf` the blog, the video
 * is the article's `video`), which is what lets a consumer treat them as one
 * description of one page instead of three unrelated claims.
 */
export function blogPostJsonLd(post: SeoPost, body?: ArticleBody): object {
  const url = blogPostUrl(post.slug)
  const description = body?.metaDescription ?? post.excerpt
  const author = post.author?.displayName ?? 'MyVow Team'
  const isVideo = Boolean(post.youtubeId)

  const publisher = {
    '@type': 'Organization',
    '@id': `${COMPANY.siteOrigin}/#organization`,
    name: COMPANY.shortName,
    legalName: COMPANY.legalName,
    url: COMPANY.siteOrigin,
  }

  const graph: Record<string, unknown>[] = [
    {
      '@type': isVideo ? 'VideoObject' : 'BlogPosting',
      '@id': `${url}#article`,
      headline: post.title,
      name: post.title,
      description,
      // The direct answer, where an answer engine looks for the claim.
      ...(body?.answer ? { abstract: body.answer } : {}),
      url,
      mainEntityOfPage: { '@type': 'WebPage', '@id': url },
      datePublished: post.publishedAt,
      dateModified: post.publishedAt,
      ...(isVideo ? { uploadDate: post.publishedAt } : {}),
      author: { '@type': 'Person', name: author },
      publisher,
      inLanguage: 'en',
      ...(post.featuredImage ? { thumbnailUrl: post.featuredImage, image: post.featuredImage } : {}),
      articleSection: splitList(post.categories)[0] ?? 'Marriage',
      keywords: splitList(post.tags).join(', '),
      isPartOf: { '@type': 'Blog', '@id': `${COMPANY.siteOrigin}/blog#blog`, name: 'MyVow Blog' },
      ...(isVideo && post.youtubeId
        ? {
            // Declared so a search engine knows the video is watchable on this
            // page. There is deliberately no `contentUrl`: the file is not
            // ours to serve, and the page is the place to watch it.
            embedUrl: `https://www.youtube-nocookie.com/embed/${post.youtubeId}`,
          }
        : {}),
    },
    {
      '@type': 'BreadcrumbList',
      '@id': `${url}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: COMPANY.siteOrigin },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: `${COMPANY.siteOrigin}/blog` },
        { '@type': 'ListItem', position: 3, name: post.title, item: url },
      ],
    },
  ]

  if (body?.faqs?.length) graph.push(faqNode(url, body.faqs))

  return { '@context': 'https://schema.org', '@graph': graph }
}

function faqNode(url: string, faqs: ArticleFaq[]): Record<string, unknown> {
  return {
    '@type': 'FAQPage',
    '@id': `${url}#faq`,
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: { '@type': 'Answer', text: faq.answer },
    })),
  }
}

/** The blog index's own graph. Kept here so both pages describe one Blog node. */
export function blogIndexJsonLd(): object {
  return {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    '@id': `${COMPANY.siteOrigin}/blog#blog`,
    name: 'MyVow Blog',
    url: `${COMPANY.siteOrigin}/blog`,
    description:
      'Devotionals, practical marriage tools, video teaching and honest restoration stories from MyVow.',
    inLanguage: 'en',
    publisher: {
      '@type': 'Organization',
      '@id': `${COMPANY.siteOrigin}/#organization`,
      name: COMPANY.shortName,
      url: COMPANY.siteOrigin,
    },
  }
}

import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { COMPANY } from '@/lib/company'
import { blogIndexJsonLd } from '@/lib/blog-seo'
import { JsonLd } from '@/components/blog/JsonLd'

/**
 * Metadata and the Blog node for everything under /blog.
 *
 * It lives in a layout because /blog itself is a client component (the
 * category filter and the pagination are stateful) and a client component
 * cannot export metadata. Without this, the roll inherited the site-wide
 * title and description and competed with the homepage for the same terms.
 *
 * An article page overrides the title and description through its own
 * generateMetadata; the Blog node below stays, which is correct -- each
 * article's structured data points at it with `isPartOf`.
 */
export const metadata: Metadata = {
  title: 'MyVow Blog | Marriage Devotionals, Tools, Video Teaching and Restoration Stories',
  description:
    'Devotionals, practical marriage tools, video teaching and honest restoration stories from couples in the middle of it. Read and watch free on MyVow.',
  keywords: [
    'christian marriage blog',
    'marriage restoration',
    'marriage devotional',
    'christian marriage videos',
    'prayer for marriage',
    'boundaries in marriage',
  ],
  alternates: { canonical: `${COMPANY.siteOrigin}/blog` },
  openGraph: {
    type: 'website',
    url: `${COMPANY.siteOrigin}/blog`,
    siteName: 'MyVow',
    title: 'MyVow Blog',
    description:
      'Devotionals, practical marriage tools, video teaching and honest restoration stories.',
  },
}

export default async function BlogLayout({ children }: { children: React.ReactNode }) {
  // The CSP has no 'unsafe-inline' for scripts, so JSON-LD carries the nonce.
  const nonce = (await headers()).get('x-nonce') ?? undefined

  return (
    <>
      <JsonLd data={blogIndexJsonLd()} nonce={nonce} />
      {children}
    </>
  )
}

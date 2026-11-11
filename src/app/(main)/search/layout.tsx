import { noindexMetadata } from '@/lib/seo'

/**
 * /search is noindex.
 *
 * One template and a free-text query parameter generate an unbounded number of
 * near-identical URLs. Letting a crawler into that spends the site's crawl
 * budget on pages that are, by construction, thinner than the pages they link
 * to -- and it is how a site ends up with thousands of indexed result pages
 * outranking the content they list.
 *
 * `follow` stays on: the links on a results page point at real content, and
 * there is no reason to stop a crawler using them. robots.ts also disallows
 * the path, so in practice most crawlers never get here; this is the directive
 * for the ones that arrive from an external link anyway.
 *
 * The route itself stays public and is declared as the WebSite node's
 * SearchAction target -- a sitelinks search box needs a working endpoint, not
 * an indexed results page.
 */
export const metadata = noindexMetadata(
  'Search',
  'Search MyVow for articles, courses, events and resources on marriage restoration.',
)

export default function SearchLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}

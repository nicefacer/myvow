/**
 * Page metadata and site-level structured data.
 *
 * Two problems this module exists to solve, both of which were costing the
 * site rankings it had already earned the content for:
 *
 * 1. DUPLICATE CONTENT ACROSS THREE HOSTS. `SHARED_PATHS` in the middleware
 *    means every legal and account page is served byte-identically on
 *    `myvow.online`, `coach.myvow.online` and `chatrestore.myvow.online`. With
 *    no canonical tag a crawler sees three copies of /terms, /privacy,
 *    /license and the rest, splits whatever authority they have between the
 *    hosts, and picks a winner itself -- frequently a subdomain. Every page
 *    built through `pageMetadata` names its one canonical URL on the main
 *    origin, so the copies consolidate instead of competing.
 *
 * 2. PAGES INHERITING THE SITE-WIDE TITLE. A page under (main) that exports no
 *    metadata of its own gets the layout's title and description. That is one
 *    title and one description shared by the homepage, /about, /programs,
 *    /shop and /events -- so they compete with each other for the same terms
 *    and none of them says what it is actually about.
 *
 * `organizationJsonLd` and `webSiteJsonLd` are the other half. `blog-seo.ts`
 * has always pointed its `publisher` at `${siteOrigin}/#organization`, but
 * until the homepage emitted that node the reference resolved to nothing: a
 * dangling @id tells a consumer no more than an absent one. The homepage now
 * defines both nodes, which is what gives every article's publisher claim
 * something to land on.
 *
 * Rules for this file:
 *
 * - Every URL is absolute and derived from `COMPANY.siteOrigin`. That is the
 *   only place the canonical origin is written down (see company.ts), and a
 *   canonical tag pointing at the wrong host is worse than none.
 * - Descriptions are written for a 150-160 character snippet. `pageMetadata`
 *   does not truncate -- a cut-off sentence in a search result is a worse
 *   outcome than a long one, and the call sites are authored, not generated.
 */
import type { Metadata } from 'next'
import { COMPANY, companyUrl } from '@/lib/company'

/** How a page describes itself to a crawler and to a share card. */
export interface PageSeo {
  /** The <title>. Branded with `· MyVow` unless it already says MyVow. */
  title: string
  /** The meta description. Aim for 150-160 characters. */
  description: string
  /** Site-root-relative path, e.g. `/about`. Becomes the canonical URL. */
  path: string
  /** Optional target terms. Not a ranking factor on its own; harmless, and read by some answer engines. */
  keywords?: readonly string[]
  /** Open Graph type. `website` for most pages, `article` for editorial. */
  ogType?: 'website' | 'article'
  /** Absolute or root-relative share image. Falls back to the site mark set on the root layout. */
  image?: string
  /**
   * Keep the page out of the index while still letting a crawler follow its
   * links. For thin, duplicated, personal or transactional pages -- a cart, a
   * password reset, a search result -- where an indexed copy only dilutes the
   * pages that should rank.
   */
  noindex?: boolean
}

/**
 * The @id of the Organization node, and of the WebSite node.
 *
 * Written down once because three separate places point at them -- the
 * homepage that defines them, `blog-seo.ts` for every article's publisher, and
 * the product pages for the seller. A typo in any one of those is a reference
 * that silently resolves to nothing.
 */
export const ORGANIZATION_ID = `${COMPANY.siteOrigin}/#organization`
export const WEBSITE_ID = `${COMPANY.siteOrigin}/#website`

/**
 * The share image used when a page has none of its own.
 *
 * Spelled out on every page rather than inherited, because Next merges
 * metadata SHALLOWLY: `openGraph` is one field, so a page that declares an
 * `openGraph` block replaces the root layout's entirely -- images and all.
 * The root layout does set `openGraph.images`, which is why this looked
 * covered and was not: every page using `pageMetadata` would have overwritten
 * it and shared with a blank card.
 */
export const DEFAULT_SHARE_IMAGE = '/og/myvow-share.png'

/**
 * The default card is a 1200 x 630 landscape image (public/og/), so it fills
 * the large card on every network. It replaced the 512px square site mark,
 * which X and LinkedIn render as a thumbnail beside the title -- a share that
 * looks like a broken link preview. Regenerate it with
 * `python3 scripts/render-share-image.py` if the headline or brand changes.
 */
export const DEFAULT_SHARE_IMAGE_SIZE = { width: 1200, height: 630 } as const

/** `{ '@id': ... }` -- how another node refers to the organisation. */
export function organizationRef(): { '@id': string } {
  return { '@id': ORGANIZATION_ID }
}

/** `Restoring Homes Through Faith` -> `Restoring Homes Through Faith · MyVow`. */
function brandTitle(title: string): string {
  return /myvow/i.test(title) ? title : `${title} · ${COMPANY.shortName}`
}

/**
 * One page's <head>.
 *
 * The canonical URL is the point of this function: it is the only thing that
 * tells a crawler which of the three hosts serving a shared path is the real
 * one. Open Graph and Twitter are built from the same title and description so
 * a share card cannot drift from the search result.
 */
export function pageMetadata(seo: PageSeo): Metadata {
  const url = companyUrl(seo.path)
  const title = brandTitle(seo.title)
  const images = seo.image
    ? [seo.image]
    : [{ url: DEFAULT_SHARE_IMAGE, ...DEFAULT_SHARE_IMAGE_SIZE, alt: `${COMPANY.shortName} — ${seo.title}` }]

  return {
    title,
    description: seo.description,
    keywords: seo.keywords ? [...seo.keywords] : undefined,
    alternates: { canonical: url },
    robots: seo.noindex ? { index: false, follow: true } : undefined,
    openGraph: {
      type: seo.ogType ?? 'website',
      url,
      siteName: COMPANY.shortName,
      title,
      description: seo.description,
      images,
    },
    twitter: {
      // Every page has a landscape image now -- its own or the default card --
      // so every page gets the large card.
      card: 'summary_large_image',
      title,
      description: seo.description,
      images,
    },
  }
}

/**
 * Metadata for a page that should not be indexed and has nothing to say to a
 * crawler beyond that -- a cart, a confirmation screen, a signed-in utility
 * page. Still carries a real title, because a browser tab and a bookmark are
 * read by people even when the page is not read by Google.
 */
export function noindexMetadata(title: string, description?: string): Metadata {
  return {
    title: brandTitle(title),
    description,
    robots: { index: false, follow: true },
  }
}

/**
 * The Organization node, at a stable @id the rest of the site points at.
 *
 * `blog-seo.ts` names this @id as every article's publisher, and the WebSite
 * node below names it as its own publisher. Defining it once on the homepage
 * and referencing it everywhere else is what makes those separate pages read
 * as one organisation rather than a dozen unrelated claims.
 *
 * Only facts from `company.ts` appear here. A structured-data block is a
 * machine-readable assertion about a real company, so nothing in it is a
 * guess -- no founding date, no employee count, no rating we cannot support.
 */
export function organizationJsonLd(): object {
  return {
    '@type': 'Organization',
    '@id': ORGANIZATION_ID,
    name: COMPANY.shortName,
    legalName: COMPANY.legalName,
    url: COMPANY.siteOrigin,
    logo: {
      '@type': 'ImageObject',
      url: companyUrl('/icons/logo-512.png'),
      width: 512,
      height: 512,
    },
    address: {
      '@type': 'PostalAddress',
      streetAddress: `${COMPANY.address.line1}, ${COMPANY.address.line2}`,
      addressLocality: COMPANY.address.city,
      addressRegion: COMPANY.address.region,
      postalCode: COMPANY.address.postalCode,
      addressCountry: COMPANY.address.country,
    },
    contactPoint: [
      {
        '@type': 'ContactPoint',
        contactType: 'customer support',
        email: COMPANY.supportEmail,
        telephone: COMPANY.phone.e164,
        availableLanguage: ['en'],
      },
      {
        '@type': 'ContactPoint',
        contactType: 'privacy',
        email: COMPANY.privacyEmail,
        availableLanguage: ['en'],
      },
    ],
  }
}

/**
 * The WebSite node.
 *
 * `potentialAction` declares the on-site search endpoint. Google uses it for
 * the sitelinks search box, and an answer engine uses it to find pages it was
 * not given in a sitemap. /search is a real route that accepts `?q=`, so this
 * is a claim the site actually honours.
 */
export function webSiteJsonLd(): object {
  return {
    '@type': 'WebSite',
    '@id': WEBSITE_ID,
    url: COMPANY.siteOrigin,
    name: COMPANY.shortName,
    description:
      "Scripture-anchored AI companion, journal and community for marriage restoration, from MyVow.",
    publisher: organizationRef(),
    inLanguage: 'en-US',
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${COMPANY.siteOrigin}/search?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  }
}

/**
 * A breadcrumb trail, for the path line a search result shows in place of a
 * raw URL. Pass the trail without the home node; this prepends it.
 */
export function breadcrumbJsonLd(
  trail: readonly { name: string; path: string }[],
): object {
  const items = [{ name: 'Home', path: '/' }, ...trail]

  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: companyUrl(item.path),
    })),
  }
}

/** Wrap one or more nodes as a single JSON-LD graph document. */
export function jsonLdGraph(...nodes: object[]): object {
  return { '@context': 'https://schema.org', '@graph': nodes }
}

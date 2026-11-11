/**
 * The SEO contract: canonical URLs, indexability, and the structured-data
 * @ids that separate pages use to refer to each other.
 *
 * Most of what this file guards is invisible when it breaks. A canonical tag
 * pointing at the wrong host, a private page that quietly becomes indexable,
 * or an @id that no longer matches the node it refers to all render perfectly
 * and cost traffic silently for weeks. That is the argument for pinning them.
 *
 * `COMPANY.siteOrigin` resolves from NEXT_PUBLIC_SITE_URL at import time and
 * next/jest loads .env, so these assert against `COMPANY.siteOrigin` itself
 * rather than a hardcoded domain -- the point is that every URL agrees with
 * that one value, whatever it is set to.
 */
import { readFileSync } from 'fs'
import path from 'path'
import { COMPANY } from '@/lib/company'
import {
  ORGANIZATION_ID,
  WEBSITE_ID,
  breadcrumbJsonLd,
  jsonLdGraph,
  noindexMetadata,
  organizationJsonLd,
  organizationRef,
  pageMetadata,
  webSiteJsonLd,
} from '@/lib/seo'

describe('pageMetadata', () => {
  const meta = pageMetadata({
    title: 'Our Programs',
    description: 'What we run and who it is for.',
    path: '/programs',
    keywords: ['marriage program'],
  })

  it('names one absolute canonical URL on the canonical origin', () => {
    expect(meta.alternates?.canonical).toBe(`${COMPANY.siteOrigin}/programs`)
  })

  it('brands a title that does not already say MyVow', () => {
    expect(meta.title).toBe('Our Programs · MyVow')
  })

  it('leaves a title that already says MyVow alone, rather than saying it twice', () => {
    const branded = pageMetadata({
      title: 'About MyVow',
      description: 'x',
      path: '/about',
    })
    expect(branded.title).toBe('About MyVow')
  })

  it('gives Open Graph the same canonical URL, title and description as the page', () => {
    expect(meta.openGraph).toMatchObject({
      url: `${COMPANY.siteOrigin}/programs`,
      title: 'Our Programs · MyVow',
      description: 'What we run and who it is for.',
      siteName: 'MyVow',
      type: 'website',
    })
  })

  it('is indexable by default -- robots is only set when noindex is asked for', () => {
    expect(meta.robots).toBeUndefined()
  })

  it('noindexes but still follows when asked, so links are not orphaned', () => {
    const hidden = pageMetadata({
      title: 'Draft product',
      description: 'x',
      path: '/shop/draft',
      noindex: true,
    })
    expect(hidden.robots).toEqual({ index: false, follow: true })
    // Still canonical: a noindex page should not disclaim its own URL.
    expect(hidden.alternates?.canonical).toBe(`${COMPANY.siteOrigin}/shop/draft`)
  })

  it('uses the large share card, with or without an image of its own', () => {
    // The default card is 1200 x 630 landscape, so it fills the large card.
    expect(pageMetadata({ title: 'A', description: 'b', path: '/a' }).twitter).toMatchObject({
      card: 'summary_large_image',
    })
    expect(
      pageMetadata({ title: 'A', description: 'b', path: '/a', image: '/x.png' }).twitter,
    ).toMatchObject({ card: 'summary_large_image' })
  })

  /**
   * Next merges metadata shallowly: an `openGraph` block on a page replaces
   * the root layout's whole block, images included. So every page has to name
   * a share image itself or share as a blank card -- which is exactly what
   * would have happened here, invisibly, because the root layout does set one.
   */
  it('always carries a share image, falling back to the 1200x630 default card', () => {
    const plain = pageMetadata({ title: 'A', description: 'b', path: '/a' })
    expect(plain.openGraph).toMatchObject({
      images: [{ url: '/og/myvow-share.png', width: 1200, height: 630 }],
    })
    expect(plain.twitter).toMatchObject({
      images: [{ url: '/og/myvow-share.png', width: 1200, height: 630 }],
    })

    const withImage = pageMetadata({
      title: 'A',
      description: 'b',
      path: '/a',
      image: '/featured.png',
    })
    expect(withImage.openGraph).toMatchObject({ images: ['/featured.png'] })
  })
})

describe('noindexMetadata', () => {
  it('keeps a page out of the index while letting a crawler follow its links', () => {
    const meta = noindexMetadata('Your cart')
    expect(meta.robots).toEqual({ index: false, follow: true })
    expect(meta.title).toBe('Your cart · MyVow')
  })

  it('declares no canonical, because a noindex utility page is not a destination', () => {
    expect(noindexMetadata('Access denied').alternates).toBeUndefined()
  })
})

describe('the structured-data graph', () => {
  it('defines the Organization at the @id the rest of the site points at', () => {
    expect(organizationJsonLd()).toMatchObject({
      '@type': 'Organization',
      '@id': ORGANIZATION_ID,
      legalName: COMPANY.legalName,
      url: COMPANY.siteOrigin,
    })
  })

  /**
   * The regression this file exists for.
   *
   * Every blog article's JSON-LD names `${siteOrigin}/#organization` as its
   * publisher. For most of this repository's life no page defined that node,
   * so the reference resolved to nothing -- the articles claimed a publisher
   * that did not exist. The homepage now defines it, and this test fails if
   * the two spellings ever drift apart again.
   */
  it('matches the publisher @id that blog-seo.ts already references', () => {
    expect(ORGANIZATION_ID).toBe(`${COMPANY.siteOrigin}/#organization`)
    expect(organizationRef()).toEqual({ '@id': ORGANIZATION_ID })
  })

  it('states only facts that come from company.ts', () => {
    const org = organizationJsonLd() as {
      address: { postalCode: string; addressCountry: string }
      contactPoint: { email: string }[]
    }
    expect(org.address.postalCode).toBe(COMPANY.address.postalCode)
    expect(org.address.addressCountry).toBe(COMPANY.address.country)
    expect(org.contactPoint.map((c) => c.email)).toContain(COMPANY.supportEmail)
  })

  it('points the WebSite at the Organization and at a search endpoint that exists', () => {
    const site = webSiteJsonLd() as {
      '@id': string
      publisher: { '@id': string }
      potentialAction: { target: { urlTemplate: string } }
    }
    expect(site['@id']).toBe(WEBSITE_ID)
    expect(site.publisher).toEqual({ '@id': ORGANIZATION_ID })
    // /search is a real route and accepts ?q=. A SearchAction naming an
    // endpoint the site does not serve is a claim it cannot honour.
    expect(site.potentialAction.target.urlTemplate).toBe(
      `${COMPANY.siteOrigin}/search?q={search_term_string}`,
    )
  })

  it('prepends Home to a breadcrumb trail and numbers the positions from one', () => {
    const crumbs = breadcrumbJsonLd([
      { name: 'Shop', path: '/shop' },
      { name: 'A Book', path: '/shop/a-book' },
    ]) as { itemListElement: { position: number; name: string; item: string }[] }

    expect(crumbs.itemListElement.map((i) => [i.position, i.name])).toEqual([
      [1, 'Home'],
      [2, 'Shop'],
      [3, 'A Book'],
    ])
    expect(crumbs.itemListElement[2].item).toBe(`${COMPANY.siteOrigin}/shop/a-book`)
  })

  it('wraps nodes in one @graph with a single @context', () => {
    const graph = jsonLdGraph(organizationJsonLd(), webSiteJsonLd()) as {
      '@context': string
      '@graph': unknown[]
    }
    expect(graph['@context']).toBe('https://schema.org')
    expect(graph['@graph']).toHaveLength(2)
  })
})

describe('default share image', () => {
  it('exists on disk at the size the metadata declares', () => {
    // A metadata tag pointing at a file that is not in public/ is a share
    // card that renders blank on every network.
    const file = path.join(process.cwd(), 'public', 'og', 'myvow-share.png')
    const png = readFileSync(file)
    // PNG IHDR: width and height are big-endian uint32 at bytes 16 and 20.
    expect(png.readUInt32BE(16)).toBe(1200)
    expect(png.readUInt32BE(20)).toBe(630)
  })
})

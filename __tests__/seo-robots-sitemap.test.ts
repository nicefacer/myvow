/**
 * @jest-environment node
 */

/**
 * What /robots.txt allows and what /sitemap.xml declares.
 *
 * These two files decide what a crawler reads and what it never sees, and both
 * are the kind of thing that is edited once and then trusted forever. The
 * assertions below are deliberately about the contract rather than the exact
 * list: that a signed-in surface cannot become crawlable, that the crawlers
 * this site wants citations from are never blocked, and that the sitemap
 * never advertises a redirect or a private path.
 */
import { COMPANY } from '@/lib/company'

jest.mock('@/lib/prisma', () => ({
  prisma: {
    event: { findMany: jest.fn().mockResolvedValue([]) },
    product: { findMany: jest.fn().mockResolvedValue([]) },
  },
}))

jest.mock('@/lib/course-builder/learning', () => ({
  listPublicCourses: jest.fn().mockResolvedValue([]),
}))

import robots from '@/app/robots'
import sitemap from '@/app/sitemap'

type Rule = { userAgent?: string | string[]; allow?: string | string[]; disallow?: string | string[] }

function rules(): Rule[] {
  const result = robots().rules
  return (Array.isArray(result) ? result : [result]) as Rule[]
}

/** The rule that applies to a crawler not named in any other rule. */
function wildcardRule(): Rule {
  const rule = rules().find((r) => r.userAgent === '*')
  if (!rule) throw new Error('robots.txt has no rule for *')
  return rule
}

function disallowList(rule: Rule): string[] {
  return Array.isArray(rule.disallow) ? rule.disallow : rule.disallow ? [rule.disallow] : []
}

/** Every user agent named in a rule that disallows the whole site. */
function fullyBlockedAgents(): string[] {
  return rules()
    .filter((r) => disallowList(r).includes('/'))
    .flatMap((r) => (Array.isArray(r.userAgent) ? r.userAgent : r.userAgent ? [r.userAgent] : []))
    .map((a) => a.toLowerCase())
}

describe('robots.txt', () => {
  it('lets an unnamed crawler read the site', () => {
    expect(wildcardRule().allow).toBe('/')
  })

  /**
   * The reason this file was added. Every one of these serves a login
   * redirect or an empty shell to a crawler, and there are enough of them to
   * bury the pages that should rank.
   */
  it.each([
    '/api/',
    '/auth/',
    '/admin',
    '/client/dashboard',
    '/coach/provider-dashboard',
    '/staff/dashboard',
    '/ambassador/dashboard',
    '/church/dashboard',
    '/ai/app',
    '/account',
    '/journal',
    '/reset-password',
    '/verify-email',
    '/forgot-password',
    '/shop/cart',
    '/shop/confirmation',
    '/chatrestore/chat',
    '/chatrestore/consent',
    '/search',
  ])('keeps %s out of the index', (path) => {
    expect(disallowList(wildcardRule())).toContain(path)
  })

  it('does not disallow any page the site is trying to rank', () => {
    const disallowed = disallowList(wildcardRule())
    for (const path of [
      '/',
      '/about',
      '/programs',
      '/blog',
      '/church',
      '/learn',
      '/events',
      '/shop',
      '/community',
      '/groups/directory',
      '/contact',
      '/register',
      '/terms',
      '/privacy',
    ]) {
      expect(disallowed).not.toContain(path)
    }
  })

  /**
   * Section 4 of the Site Terms says collecting this site's content to train
   * a model is not permitted "and no robots file on this Site should be read
   * as allowing it". A silent robots.txt is how that clause gets ignored.
   */
  it('blocks the crawlers whose published purpose is training corpora', () => {
    const blocked = fullyBlockedAgents()
    for (const agent of ['gptbot', 'google-extended', 'ccbot', 'anthropic-ai', 'bytespider']) {
      expect(blocked).toContain(agent)
    }
  })

  /**
   * The other half of that split, and easy to get wrong: blocking the fetcher
   * an answer engine uses to READ a page would undo lib/blog-seo.ts, which
   * exists to be cited by those engines.
   */
  it('never blocks a search or answer-engine fetcher', () => {
    const blocked = fullyBlockedAgents()
    for (const agent of [
      'googlebot',
      'bingbot',
      'oai-searchbot',
      'chatgpt-user',
      'perplexitybot',
      'claude-searchbot',
      'duckduckbot',
    ]) {
      expect(blocked).not.toContain(agent)
    }
  })

  it('advertises both sitemaps on the canonical origin', () => {
    expect(robots().sitemap).toEqual([
      `${COMPANY.siteOrigin}/sitemap.xml`,
      `${COMPANY.siteOrigin}/blog/sitemap.xml`,
    ])
  })
})

describe('sitemap.xml', () => {
  it('lists the public pages, every URL on the canonical origin', async () => {
    const entries = await sitemap()
    const urls = entries.map((e) => e.url)

    expect(urls).toContain(`${COMPANY.siteOrigin}/`)
    expect(urls).toContain(`${COMPANY.siteOrigin}/about`)
    expect(urls).toContain(`${COMPANY.siteOrigin}/programs`)
    expect(urls).toContain(`${COMPANY.siteOrigin}/blog`)
    for (const url of urls) {
      expect(url.startsWith(`${COMPANY.siteOrigin}/`)).toBe(true)
    }
  })

  /**
   * /chatrestore is a permanentRedirect to the ChatRestore subdomain. A
   * sitemap entry that answers 308 is a soft error in Search Console, and the
   * destination is that subdomain's own to declare.
   */
  it('does not advertise the /chatrestore redirect', async () => {
    const urls = (await sitemap()).map((e) => e.url)
    expect(urls).not.toContain(`${COMPANY.siteOrigin}/chatrestore`)
  })

  /** A sitemap that lists a path robots.txt disallows contradicts itself. */
  it('contradicts nothing that robots.txt disallows', async () => {
    const urls = (await sitemap()).map((e) => e.url)
    const disallowed = disallowList(wildcardRule())

    for (const url of urls) {
      const path = url.slice(COMPANY.siteOrigin.length)
      for (const blocked of disallowed) {
        expect(path.startsWith(blocked)).toBe(false)
      }
    }
  })

  it('has no duplicate URLs', async () => {
    const urls = (await sitemap()).map((e) => e.url)
    expect(new Set(urls).size).toBe(urls.length)
  })

  it('gives the homepage the top priority', async () => {
    const home = (await sitemap()).find((e) => e.url === `${COMPANY.siteOrigin}/`)
    expect(home?.priority).toBe(1.0)
  })

  /**
   * A sitemap is allowed to be incomplete. It is not allowed to throw: a 500
   * here teaches a crawler to stop asking for it.
   */
  it('still returns the static pages when the database is unreachable', async () => {
    const { prisma } = jest.requireMock('@/lib/prisma') as {
      prisma: { event: { findMany: jest.Mock }; product: { findMany: jest.Mock } }
    }
    prisma.event.findMany.mockRejectedValueOnce(new Error('no database'))
    prisma.product.findMany.mockRejectedValueOnce(new Error('no database'))

    const urls = (await sitemap()).map((e) => e.url)
    expect(urls).toContain(`${COMPANY.siteOrigin}/`)
    expect(urls).toContain(`${COMPANY.siteOrigin}/about`)
  })
})

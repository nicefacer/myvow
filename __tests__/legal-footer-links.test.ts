/**
 * @jest-environment node
 */

/**
 * The three things that can silently break a published policy.
 *
 * 1. A link in the footer to a page that does not exist. Sixteen entries are
 *    listed on every host; a typo in one href is a 404 a reader meets while
 *    looking for the document that tells them their rights.
 *
 * 2. A policy that exists on the main host and 404s on the other two. The
 *    product subdomains rewrite unknown paths into their own tree, so
 *    chatrestore.<host>/license without a SHARED_PATHS entry is served as
 *    /ai/license, which is nothing. This is the failure the comments in
 *    src/lib/footer-links.ts and src/middleware.ts point at each other about,
 *    and it is invisible in development on localhost:3000.
 *
 * 3. A policy published into the footer but missing from the /legal hub, which
 *    is the page a regulator or a procurement reviewer is sent to.
 *
 * None of the three is a type error, and all three are one forgotten line away
 * at any time, which is why they are asserted rather than reviewed.
 */
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn() }))

import { readFileSync } from 'fs'
import { join } from 'path'
import { NextRequest } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { middleware } from '@/middleware'
import { FOOTER_LINKS, LEGAL_LINKS } from '@/lib/footer-links'

const asToken = getToken as unknown as jest.Mock

const ROOT = join(__dirname, '..')
const source = (relative: string) => readFileSync(join(ROOT, relative), 'utf8')

/** Every policy path, which is all of them: LEGAL_LINKS holds no absolute URL. */
const PATHS = LEGAL_LINKS.map((link) => link.href)

beforeEach(() => {
  jest.clearAllMocks()
  // Signed out. A policy has to be readable by someone who has no account --
  // that is most of the people who need one.
  asToken.mockResolvedValue(null)
})

describe('the footer policy list', () => {
  it('is the list the main, coach and ChatRestore footers all render', () => {
    expect(FOOTER_LINKS.legal).toBe(LEGAL_LINKS)
    expect(source('src/components/layout/footer.tsx')).toContain('LINKS.legal.map')
    expect(source('src/app/coach/(main)/layout.tsx')).toContain('FOOTER_LINKS.legal')
    expect(source('src/app/ai/(site)/layout.tsx')).toContain("links: LEGAL_LINKS")
  })

  it('names the six agreements and policies published on 31 October 2026', () => {
    // The consumer/commercial split, the school pair, the one conduct list and
    // the disclosure policy. Asserted by label as well as path because the
    // label is what a reader scans for, and "Terms of Service: Consumer"
    // silently becoming "Consumer Terms" is a change to a published document's
    // name rather than a rename of a nav item.
    expect(LEGAL_LINKS).toEqual(
      expect.arrayContaining([
        { href: '/consumer-terms', label: 'Terms of Service: Consumer' },
        { href: '/commercial-terms', label: 'Terms of Service: Commercial' },
        { href: '/k12-terms', label: 'Terms of Service: US K-12' },
        { href: '/k12-dpa', label: 'Data Processing Agreement: US K-12' },
        { href: '/usage-policy', label: 'Usage Policy' },
        { href: '/responsible-disclosure', label: 'Responsible Disclosure Policy' },
      ])
    )
  })

  it('carries no off-site destination in the policy list', () => {
    // FOOTER_LINKS.resources holds one deliberately external entry (Google's
    // preferred-sources setting). A policy is never external: an agreement
    // served from someone else's domain is not ours to publish.
    for (const link of LEGAL_LINKS) {
      expect(link.external).toBeUndefined()
      expect(link.href.startsWith('/')).toBe(true)
    }
  })

  it('names the six documents the previous round of this work was asked for', () => {
    const labels = LEGAL_LINKS.map((link) => link.label)
    expect(labels).toEqual(
      expect.arrayContaining([
        'Site Terms',
        'License',
        'Responsible AI Policy',
        'Legal',
        'Privacy Policy',
        'Cookie Preferences',
      ])
    )
  })

  it('points every entry at a page that exists', () => {
    for (const path of PATHS) {
      expect(path.startsWith('/')).toBe(true)
      // Tolerates a page moving between route groups; what matters is that the
      // URL has a page, not which group renders it.
      const candidates = [
        `src/app/(main)${path}/page.tsx`,
        `src/app/(legal)${path}/page.tsx`,
        `src/app${path}/page.tsx`,
      ]
      const found = candidates.some((candidate) => {
        try {
          source(candidate)
          return true
        } catch {
          return false
        }
      })
      expect(found).toBe(true)
    }
  })

  it('lists no duplicate path or label', () => {
    expect(new Set(PATHS).size).toBe(PATHS.length)
    const labels = LEGAL_LINKS.map((link) => link.label)
    expect(new Set(labels).size).toBe(labels.length)
  })
})

describe('a policy reached from a product subdomain', () => {
  /** What the middleware did: passed the request through, or rewrote it somewhere. */
  async function serve(host: string, path: string) {
    const res = await middleware(new NextRequest(`http://${host}${path}`))
    return {
      passedThrough: res.headers.get('x-middleware-next') === '1',
      rewrittenTo: res.headers.get('x-middleware-rewrite'),
      redirectedTo: res.headers.get('location'),
    }
  }

  it.each(['chatrestore.localhost', 'coach.localhost', 'localhost'])(
    'is served as itself on %s, exactly as /privacy already is',
    async (host) => {
      const control = await serve(host, '/privacy')
      for (const path of PATHS) {
        const served = await serve(host, path)
        expect({ path, ...served }).toEqual({ path, ...control })
      }
    }
  )

  it('is not rewritten into the subdomain tree', async () => {
    for (const host of ['chatrestore.localhost', 'coach.localhost']) {
      for (const path of PATHS) {
        const { rewrittenTo } = await serve(host, path)
        // The failure this guards: /license becoming /ai/license or
        // /coach/license, which is a 404 wearing a working link.
        expect(rewrittenTo ?? '').not.toContain('/ai' + path)
        expect(rewrittenTo ?? '').not.toContain('/coach' + path)
      }
    }
  })

  it('carries every policy path in the middleware shared list', () => {
    // Read rather than imported: SHARED_PATHS is module-private, and making it
    // public only so a test could read it would widen the middleware's surface
    // for the test's convenience.
    const middlewareSource = source('src/middleware.ts')
    const block = middlewareSource.slice(
      middlewareSource.indexOf('const SHARED_PATHS = ['),
      middlewareSource.indexOf(']', middlewareSource.indexOf('const SHARED_PATHS = ['))
    )
    expect(block).not.toBe('')
    for (const path of PATHS) {
      expect(block).toContain(`'${path}'`)
    }
  })
})

describe('the /legal hub', () => {
  const hub = source('src/app/(main)/legal/page.tsx')

  /**
   * The hub itself, and the contact form, are not entries in its own sections:
   * a page does not index itself, and /contact is reached from the mailbox
   * table lower down instead of being described as a policy.
   */
  const INDEXED = PATHS.filter((path) => path !== '/legal' && path !== '/contact')

  it('describes every policy in the footer list as an entry of its own', () => {
    for (const path of INDEXED) {
      expect(hub).toContain(`href: '${path}'`)
    }
  })

  it('still reaches the contact form, through the mailbox table', () => {
    expect(hub).toContain('href="/contact"')
  })

  it('says what each document decides, so a reader can choose before clicking', () => {
    // `blurb: string` in the interface declaration is not an entry.
    const blurbs = (hub.match(/^\s+blurb:$/gm) ?? []).length
    expect(blurbs).toBe(INDEXED.length)
  })
})

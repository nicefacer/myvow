/**
 * @jest-environment node
 */

/**
 * The things that can silently break a published policy.
 *
 * 1. A link in the footer to a page that does not exist.
 *
 * 2. A policy that works on the main host and 404s on the other two. The
 *    product subdomains rewrite unknown paths into their own tree, so
 *    chatrestore.<host>/license without a SHARED_PATHS entry is served as
 *    /ai/license, which is nothing. Invisible in development on
 *    localhost:3000, which is exactly why it is asserted here.
 *
 * 3. A retired address that 404s instead of redirecting. Three were published
 *    and then folded into other documents -- /site-terms, /legal and /npp --
 *    and all three must still resolve, on every host. /npp carries a legal
 *    obligation: 45 CFR 164.520(c)(3) requires the Notice of Privacy Practices
 *    to be posted, and that is the address it was posted at.
 *
 * None of the three is a type error, and all three are one forgotten line away
 * at any time.
 */
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn() }))

import { readFileSync } from 'fs'
import { join } from 'path'
import { NextRequest } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { middleware } from '@/middleware'
import { FOOTER_LINKS, LEGAL_LINKS, RETIRED_LEGAL_PATHS } from '@/lib/footer-links'

const asToken = getToken as unknown as jest.Mock

const ROOT = join(__dirname, '..')
const source = (relative: string) => readFileSync(join(ROOT, relative), 'utf8')

/** The paths in the footer. LEGAL_LINKS holds no absolute URL. */
const PATHS = LEGAL_LINKS.map((link) => link.href)

/** Everything that must resolve: what is linked, plus what used to be. */
const ALL_PATHS = [...PATHS, ...RETIRED_LEGAL_PATHS]

/** The six documents the owner settled on, in the order they were given. */
const THE_SIX = [
  'Terms & Conditions',
  'License',
  'Privacy Policy',
  'Cookie Preferences',
  'Refund Policy',
  'Responsible AI Policy',
]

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
    expect(source('src/app/ai/(site)/layout.tsx')).toContain('links: LEGAL_LINKS')
  })

  it('is the six documents, in order, plus the contact form', () => {
    const labels = LEGAL_LINKS.map((link) => link.label)
    expect(labels).toEqual([...THE_SIX, 'Contact Us'])
  })

  it('no longer offers the three that were folded in', () => {
    for (const retired of RETIRED_LEGAL_PATHS) {
      expect(PATHS).not.toContain(retired)
    }
  })

  it('points every entry at a page that exists', () => {
    for (const path of ALL_PATHS) {
      expect(path.startsWith('/')).toBe(true)
      // Tolerates a page moving between route groups; what matters is that the
      // URL has a page, not which group renders it.
      const found = [
        `src/app/(main)${path}/page.tsx`,
        `src/app/(legal)${path}/page.tsx`,
        `src/app${path}/page.tsx`,
      ].some((candidate) => {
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
      for (const path of ALL_PATHS) {
        const served = await serve(host, path)
        expect({ path, ...served }).toEqual({ path, ...control })
      }
    }
  )

  it('is not rewritten into the subdomain tree', async () => {
    for (const host of ['chatrestore.localhost', 'coach.localhost']) {
      for (const path of ALL_PATHS) {
        const { rewrittenTo } = await serve(host, path)
        // The failure this guards: /license becoming /ai/license or
        // /coach/license, which is a 404 wearing a working link.
        expect(rewrittenTo ?? '').not.toContain('/ai' + path)
        expect(rewrittenTo ?? '').not.toContain('/coach' + path)
      }
    }
  })

  it('carries every policy path, retired ones included, in the shared list', () => {
    // Read rather than imported: SHARED_PATHS is module-private, and making it
    // public only so a test could read it would widen the middleware's surface
    // for the test's convenience.
    const middlewareSource = source('src/middleware.ts')
    const open = middlewareSource.indexOf('const SHARED_PATHS = [')
    const block = middlewareSource.slice(open, middlewareSource.indexOf(']', open))
    expect(open).toBeGreaterThan(-1)
    for (const path of ALL_PATHS) {
      expect(block).toContain(`'${path}'`)
    }
  })
})

describe('the three retired addresses', () => {
  const REDIRECTS: Record<string, string> = {
    '/site-terms': '/terms#website',
    '/legal': '/terms#directory',
    '/npp': '/privacy#clinical-npp',
  }

  it.each(Object.entries(REDIRECTS))('%s redirects to %s', (from, to) => {
    expect(source(`src/app/(main)${from}/page.tsx`)).toContain(`redirect('${to}')`)
  })

  it('redirects into an anchor that exists on the page it points at', () => {
    const terms = source('src/app/(main)/terms/page.tsx')
    expect(terms).toContain('id="website"')
    expect(terms).toContain('id="directory"')
    expect(source('src/app/(main)/privacy/page.tsx')).toContain('id="clinical-npp"')
  })

  it('covers every retired path with a redirect, so none can be forgotten', () => {
    expect(Object.keys(REDIRECTS).sort()).toEqual([...RETIRED_LEGAL_PATHS].sort())
  })
})

describe('the documents that absorbed the others', () => {
  const terms = source('src/app/(main)/terms/page.tsx')

  it('keeps sections 1 to 17 numbered as they were, so citations still resolve', () => {
    // The Refund Policy, the License, the Responsible AI Policy and the
    // Privacy Policy all cite terms sections by number, and the lettering
    // (5a, 8.3a, 16a, 16b, 16c) is the trace of earlier amendments.
    for (const id of [
      'agreement',
      'not-professional-advice',
      'acceptable-use',
      'conduct',
      'our-content',
      'subscriptions',
      'liability',
      'termination',
      'law',
      'your-data',
      'infringement',
      'force-majeure',
      'general',
    ]) {
      expect(terms).toContain(`id="${id}"`)
    }
    expect(terms).toContain('5a. How you treat other people')
    expect(terms).toContain('16b. Copyright and takedown')
  })

  it('carries the website terms and the directory as new sections, not renumbered ones', () => {
    expect(terms).toContain('18. Using this website')
    expect(terms).toContain('19. The other policies')
    expect(terms).toContain('20. Which mailbox to write to')
    expect(terms).toContain('21. Contact')
  })

  it('gives a document this long a contents list', () => {
    expect(terms).toContain('aria-label="Contents"')
  })
})

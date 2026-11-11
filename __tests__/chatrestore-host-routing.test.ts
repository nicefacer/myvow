/**
 * @jest-environment node
 */

/**
 * How the middleware routes chatrestore.<host>.
 *
 * Two things are asserted, and both were broken.
 *
 * First, the pages ChatRestore's own emails link to. /verify-email,
 * /reset-password and /forgot-password are in SHARED_PATHS because the main
 * site and the coach subdomain genuinely do share one copy of them -- but on
 * ChatRestore's host that shared copy is the main site's (main) layout, which
 * wraps every child in MyVow's Header, Footer and MobileNav. Following a
 * ChatRestore confirmation link therefore landed a new user on a page selling
 * the membership. CHATRESTORE_OWN_PATHS is the override that rewrites those
 * three into ChatRestore's own tree, and only on ChatRestore's host.
 *
 * Second, the way through to the admin back office. ChatRestore reports to
 * admin, /admin is in MAIN_ONLY_PREFIXES so the subdomain forwards it rather
 * than serving it -- but the forward was conditional on NEXT_PUBLIC_APP_URL,
 * and with that unset (the default on a dev machine) the request fell through,
 * became /ai/admin, matched no route and 404'd. An administrator on
 * chatrestore.localhost:3000 could not reach the admin pages for the product
 * they were looking at, and nothing said why.
 */
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn() }))

import { readFileSync } from 'fs'
import { join } from 'path'
import { NextRequest } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { middleware } from '@/middleware'

const asToken = getToken as unknown as jest.Mock

function get(host: string, path: string) {
  return middleware(
    new NextRequest(`http://${host}${path}`, { headers: { host } })
  )
}

/** Where the middleware rewrote the request to, or null if it did not. */
function rewrittenTo(res: Response): string | null {
  const url = res.headers.get('x-middleware-rewrite')
  return url ? new URL(url).pathname : null
}

function redirectedTo(res: Response): string | null {
  return res.headers.get('location')
}

function passedThrough(res: Response): boolean {
  return res.headers.get('x-middleware-next') === '1'
}

beforeEach(() => {
  jest.clearAllMocks()
  asToken.mockResolvedValue(null)
  delete process.env.NEXT_PUBLIC_APP_URL
  delete process.env.NEXT_PUBLIC_SITE_URL
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
  delete process.env.NEXT_PUBLIC_APP_URL
  delete process.env.NEXT_PUBLIC_SITE_URL
})

describe('the pages ChatRestore emails link to', () => {
  const OWN = ['/verify-email', '/reset-password', '/forgot-password']

  it.each(OWN)('serves %s from ChatRestores own tree on its own host', async (path) => {
    expect(rewrittenTo(await get('chatrestore.localhost:3000', path))).toBe(`/ai${path}`)
  })

  it.each(OWN)('leaves %s on the main site when the main site serves it', async (path) => {
    expect(passedThrough(await get('localhost:3000', path))).toBe(true)
  })

  // The coach subdomain has no copy of these pages, so it must keep getting
  // the shared one. Taking them out of SHARED_PATHS wholesale would have
  // 404'd every coach password reset.
  it.each(OWN)('keeps %s shared on the coach subdomain', async (path) => {
    expect(rewrittenTo(await get('coach.localhost:3000', path))).toBeNull()
    expect(passedThrough(await get('coach.localhost:3000', path))).toBe(true)
  })

  // Found by this test: the subdomain rewrite built its target from the
  // pathname alone, so every search parameter was dropped. For this page that
  // is fatal -- the token IS the confirmation -- and it was already silently
  // losing referral codes and deep links on both product subdomains.
  it('carries the token through the rewrite', async () => {
    const res = await get('chatrestore.localhost:3000', '/verify-email?token=abc123')
    const url = res.headers.get('x-middleware-rewrite')
    expect(url).toContain('/ai/verify-email')
    expect(url).toContain('token=abc123')
  })

  it('carries a query string through any subdomain rewrite', async () => {
    const signup = await get('chatrestore.localhost:3000', '/signup?ref=amb-7&next=%2Fapp')
    expect(signup.headers.get('x-middleware-rewrite')).toContain('ref=amb-7')
    expect(signup.headers.get('x-middleware-rewrite')).toContain('next=%2Fapp')

    const coach = await get('coach.localhost:3000', '/meet-your-coach/jane?from=search')
    expect(coach.headers.get('x-middleware-rewrite')).toContain('from=search')
  })

  // The sign-in and sign-up pages, the API and the legal pages stay shared:
  // one agreement cannot have a different text per host, and a second copy of
  // a captcha-guarded registration POST is how one of them ends up with the
  // weaker checks.
  it.each(['/auth/c/login', '/api/auth/session', '/privacy', '/terms', '/register'])(
    'leaves %s shared on ChatRestores host',
    async (path) => {
      expect(rewrittenTo(await get('chatrestore.localhost:3000', path))).toBeNull()
    }
  )
})

describe('the way through to the admin back office', () => {
  it('forwards /admin to the main site with no environment configured at all', async () => {
    const target = redirectedTo(await get('chatrestore.localhost:3000', '/admin'))
    expect(target).toBe('http://localhost:3000/admin')
  })

  it('forwards a specific admin page, keeping the path and the query', async () => {
    const target = redirectedTo(
      await get('chatrestore.localhost:3000', '/admin/chatrestore-cases?status=open')
    )
    expect(target).toBe('http://localhost:3000/admin/chatrestore-cases?status=open')
  })

  it('honours NEXT_PUBLIC_APP_URL when it is set', async () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://myvow.online'
    const target = redirectedTo(await get('chatrestore.localhost:3000', '/admin'))
    expect(target).toBe('https://myvow.online/admin')
  })

  // Derived from the request's own host, so a deployed subdomain forwards to
  // its own main site rather than to whatever a dev default happened to be.
  it('derives the production origin over https', async () => {
    const target = redirectedTo(await get('chatrestore.myvow.online', '/admin'))
    expect(target).toBe('https://myvow.online/admin')
  })

  it('forwards the other main-site dashboards the same way', async () => {
    for (const path of ['/client/dashboard', '/staff/dashboard', '/ambassador/dashboard']) {
      expect(redirectedTo(await get('chatrestore.localhost:3000', path))).toBe(
        `http://localhost:3000${path}`
      )
    }
  })

  // Only the labels this app actually serves a product on are stripped. A
  // blanket "remove the first label" would turn www.myvow.online into
  // myvow.online and any other subdomain into something it is not.
  it('leaves a host it does not recognise alone', async () => {
    const res = await get('www.myvow.online', '/admin')
    expect(redirectedTo(res)).not.toBe('https://myvow.online/admin')
  })
})

describe('cross-host redirects keep their origin', () => {
  /**
   * The regression this guards, which a unit test cannot observe directly.
   *
   * NextResponse.redirect(new URL('http://localhost:3000/admin')) emits
   * `Location: /admin` in the real Next runtime when the request arrived on
   * chatrestore.localhost:3000 -- the origin is stripped, because it treats
   * the two *.localhost names as one host. The browser resolves that against
   * the host it is already on and asks chatrestore.localhost:3000/admin again,
   * which forwards again: ERR_TOO_MANY_REDIRECTS, confirmed with curl against
   * a running server (5 hops, same URL, still 307).
   *
   * Under Jest, NextResponse.redirect keeps the absolute URL, so the assertion
   * in the suite above passes either way and cannot tell the two apart. What
   * this asserts instead is the MECHANISM: that the two host-to-host hops set
   * the header themselves rather than going through NextResponse.redirect. It
   * cannot prove the fix works -- only a live request does that -- but it does
   * fail if somebody puts the broken form back.
   */
  const middleware = readFileSync(join(__dirname, '..', 'src', 'middleware.ts'), 'utf8')

  it('sets Location itself for a hop to another host', () => {
    expect(middleware).toContain('function crossHostRedirect')
    expect(middleware).toMatch(/headers: \{ Location: target\.toString\(\) \}/)
  })

  it('routes both host-to-host hops through that helper', () => {
    // The retired myvowai host, and the main-site forward.
    expect(middleware).toContain('crossHostRedirect(target, 308)')
    expect(middleware).toContain('crossHostRedirect(target)')
    // And neither of them through the one that loses the origin.
    expect(middleware).not.toContain('NextResponse.redirect(target')
  })

  // The same-host redirects are correct as relative paths and must stay that
  // way: a login hop belongs on the host the member is already on.
  it('leaves same-host redirects relative', () => {
    expect(middleware).toContain('NextResponse.redirect(loginUrl)')
    expect(middleware).toContain("NextResponse.redirect(new URL('/unauthorized', request.url))")
  })
})

describe('the workspace front door', () => {
  // chatrestore.<host>/app is the product's front door: a signed-out visitor
  // sees the landing page there rather than being bounced to a login.
  it('shows a signed-out visitor the get-started page, not a login redirect', async () => {
    const res = await get('chatrestore.localhost:3000', '/app')
    expect(rewrittenTo(res)).toBe('/ai/get-started')
  })

  it('rewrites the new workspace pages into the ai tree', async () => {
    asToken.mockResolvedValue({
      role: 'MEMBER',
      email: 'member@example.invalid',
      loginVerified: true,
    })

    for (const page of ['images', 'collections', 'projects', 'connectors', 'vibe-koda', 'plan']) {
      expect(rewrittenTo(await get('chatrestore.localhost:3000', `/app/${page}`))).toBe(
        `/ai/app/${page}`
      )
    }
  })

  // /signup, not /login: this host only ever shows a guarded path to somebody
  // signed out, so most people bounced here have no account to sign in with.
  // The deep link is carried as callbackUrl, which RegisterForm reads, and
  // /signup links to /login for returning members -- so neither half of the
  // audience is stranded. What must never happen is the member portal: someone
  // who came for the model is not asked to sign in to the membership.
  it('sends a signed-out visitor on a workspace page to ChatRestores own sign-up', async () => {
    const target = redirectedTo(await get('chatrestore.localhost:3000', '/app/collections'))
    expect(target).toContain('/signup')
    expect(target).toContain('callbackUrl=%2Fapp%2Fcollections')
    expect(target).not.toContain('/auth/c/login')
  })

  // The main domain does not serve either product's own tree directly.
  it('404s the ai tree on the main host', async () => {
    expect(rewrittenTo(await get('localhost:3000', '/ai/app'))).toBe('/404')
  })
})

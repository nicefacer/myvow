// Routing, role authorisation, and the code second-factor gate.
import { NextRequest, NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { COMPANY } from '@/lib/company'
import { objectStoreOrigin } from '@/lib/storage/object-store-origin'
import { imgSrcHostList } from '@/lib/security/image-sources'
import { frameSrcHostList } from '@/lib/security/frame-sources'
import { chatwootCspSources } from '@/lib/chatwoot/config'
import { encodeNext } from '@/lib/callback-url'
import { adminPageForDataPath, adminPageForPath } from '@/lib/admin-pages/registry'
import { isSameOriginRequest } from '@/lib/security/same-origin'

const ROLE_HIERARCHY: Record<string, number> = {
  GUEST: 0,
  MEMBER: 1,
  VOLUNTEER: 3,
  COACH: 3,
  STAFF: 4,
  ADMIN: 5,
  SUPER_ADMIN: 6,
}

/**
 * Each portal is its own tree with its own login page. Order matters: the
 * first prefix that matches a request wins, so list longer paths first.
 */
const PORTALS = [
  {
    // The ChatGPT-style ChatRestore workspace, served at chatrestore.<host>/app.
    //
    // Its front door is ChatRestore's own, on this host (/signup and /login
    // rewrite to /ai/signup and /ai/login), never the member portal's.
    // ChatRestore is bought and priced on its own, so someone who came for the
    // model is not asked to sign in to the membership to reach it. The
    // identity behind it is still the one MyVow account -- see
    // src/app/ai/login/page.tsx.
    //
    // Turned-away visitors go to /signup rather than /login because this host
    // only ever shows a guarded path to somebody signed out, and they have no
    // account to sign in with. The callbackUrl set below is honoured there
    // (RegisterForm reads it), and /signup links to /login for returning
    // members, so neither half of the audience is stranded.
    prefix: '/ai/app',
    login: '/signup',
    roles: ['MEMBER', 'VOLUNTEER', 'COACH', 'STAFF', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    prefix: '/admin',
    login: '/auth/d/login',
    roles: ['ADMIN', 'SUPER_ADMIN'],
  },
  {
    prefix: '/staff/dashboard',
    login: '/auth/s/login',
    roles: ['STAFF', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    prefix: '/coach/provider-dashboard',
    login: '/auth/o/login',
    roles: ['COACH', 'STAFF', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    prefix: '/ambassador/dashboard',
    login: '/auth/a/login',
    roles: ['VOLUNTEER', 'STAFF', 'ADMIN', 'SUPER_ADMIN'],
  },
  {
    prefix: '/client/dashboard',
    login: '/auth/c/login',
    roles: ['MEMBER', 'VOLUNTEER', 'COACH', 'STAFF', 'ADMIN', 'SUPER_ADMIN'],
  },
] as const

/** API namespaces that require an authenticated admin. */
const ADMIN_API_PREFIX = '/api/admin'

/**
 * The part of the admin API that staff are supposed to reach -- now written
 * down in the admin-page registry (src/lib/admin-pages/registry.ts), not here.
 *
 * The human review queue is worked by STAFF. Every one of its handlers says so
 * -- listing, claiming, completing and revealing all gate on STAFF_ROLES in
 * src/lib/reviews/transition-response.ts, which is STAFF, ADMIN, SUPER_ADMIN --
 * and the two that need more ask for more themselves: release is gated on
 * SUPERVISOR_ROLES inside the handler, and the identity reveal is additionally
 * rate limited per account and writes an append-only row before it returns a
 * name.
 *
 * The blanket ADMIN floor on /api/admin therefore did not add a layer to those
 * checks; it contradicted them. STAFF never reached the endpoints at all, the
 * STAFF branch of four handlers was unreachable, and the queue built for
 * pastors could only be worked by administrators. The exception drops the
 * floor to STAFF for /api/admin/reviews and /api/admin/escalations and nothing
 * else, leaving each handler's own gate as the thing that actually decides.
 *
 * /api/admin/escalations is in the list for the same reason and was missed the
 * first time. Its handler gates on the same STAFF_ROLES, and the list it serves
 * -- cases the safety layer flagged, and the one endpoint anywhere that can mark
 * one handled -- is pastoral triage work, the same job as the queue beside it.
 * Left out, that handler's STAFF branch was unreachable: the widening was done
 * precisely to remove branches like it, and stopped one endpoint short. It
 * failed closed, so nothing leaked; what it cost is a pastor being unable to
 * clear a case the safety layer raised. Widening it rather than narrowing the
 * handler, because STAFF already claims, answers and reveals identities on the
 * queue -- a two-value status flag on a pseudonymous list is less reach than
 * they hold already, and narrowing would take the endpoint away from the people
 * whose job it is.
 *
 * Those two paths are the `dataPaths` of the registry's chatrestore-cases
 * entry. What used to be a hard-coded list here is now one registry field, so
 * the page, the people it is offered to and the API it calls are written down
 * in one place and cannot drift apart. The matching rules did not move: a path
 * segment and never a bare string prefix, so a future /api/admin/reviewsomething
 * does not inherit this audience by accident.
 *
 * Only data paths under /api/admin are ever seen by this check. The registry
 * currently lists none outside it; if one is added, it never reaches the role
 * check below, because the middleware guards no API namespace but /api/admin.
 * The handlers behind pages like events, reports, payroll and beneficiaries
 * gate themselves, and that gate is their only one.
 *
 * What this stage does for a registry path is an outer filter and no more: it
 * admits the roles the page is offered to plus the two admin roles, and the
 * server-side guard (src/lib/admin-pages/access.ts) reads the database to
 * decide whether this particular person holds the grant.
 *
 * `wired` is what this stage keys on, and it means only that: middleware may
 * admit the portal roles to this page. It does not say the page then asks for a
 * grant -- that is the page's own business, recorded separately as
 * `grantEnforced`. The case queue is the live example: wired, so STAFF reach it,
 * and its guard still admits every STAFF member by role until Task 13 flips it.
 *
 * An unwired entry has nothing downstream that was written for this audience --
 * several render their data on the server with no check of their own -- so the
 * ADMIN floor is still the only thing between it and a reader. Dropping the
 * floor there does not defer the decision, it removes it. Unwired entries are
 * therefore treated as if they were not in the registry at all, and a page
 * starts being admitted here the moment it is marked wired.
 */
function registryPageFor(pathname: string, routePath: string, isAdminApi: boolean) {
  const page = isAdminApi ? adminPageForDataPath(pathname) : adminPageForPath(routePath)
  return page?.wired ? page : undefined
}

/**
 * Paths that mean the same thing on every host, so a subdomain must serve them
 * as-is instead of rewriting them into its own prefix. Without this, signing in
 * from chatrestore.<host> would rewrite /auth/c/login to /ai/auth/c/login and 404.
 *
 * Every published policy belongs here, and for the same reason: all three
 * footers link the policies relatively, and one agreement cannot have a
 * different text per host. The list is kept in step with LEGAL_LINKS in
 * src/lib/footer-links.ts -- a policy in one and not the other is a footer
 * link that 404s on the product subdomains, which is the failure
 * `__tests__/legal-footer-links.test.ts` fails the build on.
 *
 * The three retired addresses (/site-terms, /legal, /npp) stay in the list
 * even though no footer links them. Each is a published URL whose page now
 * redirects into the document that absorbed it, and a path missing from here
 * is rewritten into the subdomain's own tree -- so dropping them would turn
 * the redirects into 404s on exactly the two hosts nobody tests on. /npp
 * matters most: the HIPAA posting requirement is why that address exists.
 */
const SHARED_PATHS = [
  '/api',
  '/auth',
  '/register',
  '/verify-email',
  '/reset-password',
  '/forgot-password',
  '/unauthorized',
  '/contact',
  // The six published policies.
  // The Myvow Help Center. Shared so coach.<host> and chatrestore.<host>
  // link to the one copy rather than rewriting it into their own trees.
  '/help',
  '/legal',
  '/site-terms',
  '/terms',
  '/consumer-terms',
  '/commercial-terms',
  '/k12-terms',
  '/k12-dpa',
  '/license',
  '/usage-policy',
  '/responsible-ai',
  '/privacy',
  '/cookie-preferences',
  '/refund',
  '/responsible-disclosure',
  // Retired addresses whose pages redirect into the above.
  '/site-terms',
  '/legal',
  '/npp',
]

function isSharedPath(pathname: string): boolean {
  return SHARED_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'))
}

/**
 * Shared paths that ChatRestore nevertheless serves from its OWN tree.
 *
 * These three are the pages ChatRestore's account emails link to. They are in
 * SHARED_PATHS because the coach subdomain and the main site genuinely do share
 * one copy of them, and taking them out of that list wholesale would 404 them
 * on coach.<host>. But on ChatRestore's host the shared copy was the bug: the
 * main site's (main) layout wraps every child in MyVow's Header, Footer and
 * MobileNav, so following a ChatRestore confirmation link landed a new user on
 * a page selling the membership -- a product they had not signed up for and may
 * never have heard of.
 *
 * So ChatRestore gets its own, at src/app/ai/(auth)/*, and this list is the
 * override that reaches them: on chatrestore.<host> /verify-email rewrites to
 * /ai/verify-email, while every other host keeps the shared page.
 *
 * Only pages are listed, never an API namespace. /api stays shared for both
 * products on purpose -- one captcha-guarded registration, one token mint, one
 * token consume -- and the brand of the mail those endpoints send is decided
 * from the same Host header this function reads (src/lib/auth-brand.ts), so the
 * page and the email it came from can never disagree about which product a
 * person is in.
 */
const CHATRESTORE_OWN_PATHS = ['/verify-email', '/reset-password', '/forgot-password']

function isChatRestoreOwnPath(pathname: string): boolean {
  return CHATRESTORE_OWN_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'))
}

/** Static assets (anything with a file extension) are served from the root. */
function isAssetPath(pathname: string): boolean {
  return /\.[a-z0-9]+$/i.test(pathname)
}

/**
 * Portal trees only the main site serves. A product subdomain rewrites unknown
 * paths into its own prefix, so reaching one of these from chatrestore.<host> would
 * 404 rather than land anywhere useful. They are sent to the main site instead.
 */
const MAIN_ONLY_PREFIXES = [
  '/client/dashboard',
  '/ambassador/dashboard',
  '/staff/dashboard',
  '/admin',
]

function mainOnlyMatch(pathname: string): boolean {
  return MAIN_ONLY_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))
}

/**
 * A redirect to another host, with the origin intact.
 *
 * NextResponse.redirect() does not survive this trip. Given
 * http://localhost:3000/admin while the request arrived on
 * chatrestore.localhost:3000, the Next runtime emits `Location: /admin` --
 * origin stripped, because it treats the two *.localhost names as one host.
 * The browser then resolves that against the host it is already on, asks
 * chatrestore.localhost:3000/admin again, and this forward fires again:
 * ERR_TOO_MANY_REDIRECTS on the admin pages for the product an administrator
 * was looking at.
 *
 * A hand-built response sets the header verbatim, so the origin is still there
 * when the browser reads it.
 *
 * Worth knowing when changing this: a unit test cannot catch the regression.
 * Under Jest, NextResponse.redirect() keeps the absolute URL and the assertion
 * passes -- the stripping is the real runtime's behaviour, so only a live
 * request shows it. The test below this one asserts the shape it can; the
 * evidence that it works is a curl against a running server.
 */
function crossHostRedirect(target: URL, status = 307): NextResponse {
  return new NextResponse(null, { status, headers: { Location: target.toString() } })
}

/**
 * Where the main site is, as seen from a product subdomain.
 *
 * NEXT_PUBLIC_APP_URL is the configured answer and wins when it is set. The
 * fallback derives the origin from the request's own host by dropping the
 * product label -- chatrestore.localhost:3000 gives localhost:3000, and
 * coach.myvow.online gives myvow.online.
 *
 * That fallback is the fix for a real dead end. ChatRestore reports to the
 * admin back office: /admin/chatrestore-cases, -revenue, -quality,
 * -moderation, -pathways and -milestones are all main-site pages, and /admin is
 * in MAIN_ONLY_PREFIXES precisely so a subdomain forwards them instead of
 * trying to serve them. But the forward was conditional on an environment
 * variable, and with neither NEXT_PUBLIC_APP_URL nor NEXT_PUBLIC_SITE_URL set
 * -- the default on a dev machine -- the request fell through to the rewrite
 * below, became /ai/admin, matched no route and 404'd. An administrator on
 * chatrestore.localhost:3000 could not reach the admin pages for the very
 * product they were looking at, and nothing said why.
 *
 * Returns null only when the host header is missing or unusable, in which case
 * the caller leaves the request alone rather than guessing an origin.
 */
function mainSiteOrigin(hostname: string, request: NextRequest): string | null {
  const configured = process.env.NEXT_PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_SITE_URL
  if (configured) return configured

  if (!hostname) return null
  // Only ever strips a label this app actually serves a product on. A blanket
  // "remove the first label" would turn www.myvow.online into myvow.online and
  // any other subdomain into something it is not.
  const label = ['chatrestore.', 'myvowai.', 'coach.'].find((p) => hostname.startsWith(p))
  if (!label) return null

  const bare = hostname.slice(label.length)
  if (!bare) return null
  // The dev server is plain http and the browser is strict about it; anything
  // else is https. x-forwarded-proto wins where a proxy sets it.
  const forwarded = request.headers.get('x-forwarded-proto')
  const isLocal = bare.startsWith('localhost') || bare.startsWith('127.')
  const proto = forwarded || (isLocal ? 'http' : 'https')
  return `${proto}://${bare}`
}

/** True for `/ai` and anything beneath it, but not for e.g. `/aid`. */
function isAiTree(pathname: string): boolean {
  return pathname === '/ai' || pathname.startsWith('/ai/')
}

/**
 * Routes a signed-in-but-not-stepped-up user is still allowed to reach, so the
 * verification gate itself is never caught by its own guard.
 */
function isStepUpExempt(pathname: string): boolean {
  return (
    pathname.startsWith('/auth/') ||
    pathname.startsWith('/api/auth/') ||
    pathname === '/unauthorized' ||
    pathname === '/verify-email' ||
    pathname === '/reset-password' ||
    pathname === '/forgot-password'
  )
}

/**
 * The external `img-src` hosts -- MyVow's own subdomains (derived from the
 * canonical origin, never hardcoded), Unsplash and the object store -- come
 * from src/lib/security/image-sources.ts, the same list the coach storefront
 * validates saved image addresses against, so a saved image is always one the
 * browser will load.
 */

/**
 * Builds a per-request Content Security Policy.
 *
 * `script-src` needs no 'unsafe-inline' escape hatch because this app mounts
 * no third-party scripts: @stripe/stripe-js and @vercel/analytics are
 * installed but never imported, the Cap CAPTCHA is a bundled dynamic import,
 * and next/font/google self-hosts at build time. 'strict-dynamic' lets Next's
 * nonced bootstrap load the chunks it needs. The one script from elsewhere --
 * the Chatwoot live-chat SDK, from MyVow's own self-hosted instance -- is
 * inserted by that trusted bundle, so it too needs no host entry here.
 *
 * `style-src` does need it: Next injects inline <style> during hydration and
 * next/font emits inline @font-face rules.
 */
function contentSecurityPolicy(nonce: string): string {
  const isDev = process.env.NODE_ENV !== 'production'
  // Course and user media live in the S3-compatible object store. Browsers
  // upload to it with presigned PUTs and follow /api/media/objects redirects
  // to it for reads, so its one origin is allowed for images, media and
  // uploads -- and for nothing else.
  const storage = objectStoreOrigin()
  const storageSrc = storage ? ` ${storage}` : ''
  // The self-hosted Chatwoot instance behind live chat (src/lib/chatwoot).
  // Its origin is allowed for the widget's iframe, its images and its live
  // connection, and nothing else. The SDK script itself needs no entry: it is
  // inserted by our own nonced bundle, which 'strict-dynamic' trusts. Empty
  // when CHATWOOT_BASE_URL is unset, leaving the policy as it was.
  const chat = chatwootCspSources()
  const chatHttp = chat.http.map((o) => ` ${o}`).join('')
  const chatSocket = chat.socket.map((o) => ` ${o}`).join('')
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'unsafe-inline'${chatHttp}`,
    // Unsplash serves the blog and marketing imagery. It is a third party that
    // sees a visitor's IP and referring page, so it is scoped to images only
    // and must not be extended to any other directive.
    `img-src 'self' data: blob: ${imgSrcHostList().join(' ')}${chatHttp}`,
    `media-src 'self' blob:${storageSrc}`,
    // The blog video library plays on MyVow pages, which needs a frame-src:
    // `default-src 'self'` above would otherwise block the player. The list
    // is the privacy-variant player origin (plus the standard one it
    // sometimes redirects to) and nothing else, and those origins are allowed
    // for frames only -- see src/lib/security/frame-sources.ts. The frame is
    // inserted on press-play, so reading a page makes no request to the video
    // host.
    `frame-src 'self' ${frameSrcHostList().join(' ')}${chatHttp}`,
    "font-src 'self'",
    `connect-src 'self'${storageSrc}${chatHttp}${chatSocket}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Only in production. The dev server is plain http on localhost, so
    // upgrading same-origin requests to https makes every fetch (including
    // next-auth's /api/auth/* calls behind signOut) fail with "Failed to
    // fetch" on any host the browser does not treat as a secure context.
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ')
}

/**
 * Entry point. Generates the nonce, hands the routing decision to
 * `routeRequest`, then stamps the policy onto whatever response comes back.
 *
 * Wrapping the whole handler rather than each of its ten return statements
 * keeps the routing logic readable and makes it impossible to add a new exit
 * path that forgets the header.
 *
 * CSP_REPORT_ONLY=1 downgrades to Content-Security-Policy-Report-Only. It is
 * unset by default: the policy enforces in production from first deploy. The
 * flag exists as a rollback lever that needs no code change.
 */
export async function middleware(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const csp = contentSecurityPolicy(nonce)

  const requestHeaders = new Headers(request.headers)
  // Read by the root layout, and passed to next-themes so its inline theme
  // script carries the nonce.
  requestHeaders.set('x-nonce', nonce)
  // Next parses the nonce out of this request header and stamps it onto its
  // own bootstrap script tags. Setting it on the response alone is not enough:
  // the framework's scripts would go out un-nonced and be blocked.
  requestHeaders.set('Content-Security-Policy', csp)

  const response = await routeRequest(request, requestHeaders)

  const header =
    process.env.CSP_REPORT_ONLY === '1'
      ? 'Content-Security-Policy-Report-Only'
      : 'Content-Security-Policy'
  response.headers.set(header, csp)
  return response
}

async function routeRequest(request: NextRequest, requestHeaders: Headers) {
  const url = request.nextUrl
  const { pathname } = url
  const hostname = request.headers.get('host') || ''

  // --- Cross-site writes -------------------------------------------------
  // Refused before anything else looks at the request, because the session
  // cookie behind it is sent by the browser whether or not the member meant
  // to send the request at all. This is the one place in the app that can say
  // so for every route at once -- the per-handler gates each answer "who is
  // this", and none of them can answer "did another site cause this".
  //
  // Placed above the subdomain routing on purpose: a cross-site POST should
  // not be rewritten, forwarded to another host, or have a portal role
  // resolved for it. It should stop.
  //
  // Safe methods, the machine namespaces (webhooks, cron, SCIM, NextAuth's
  // own routes) and callers that send no Origin at all are not touched --
  // src/lib/security/same-origin.ts says why for each.
  if (!isSameOriginRequest(request)) {
    console.warn(`Cross-site ${request.method} refused: ${pathname}`)
    return NextResponse.json({ error: 'Cross-site request refused' }, { status: 403 })
  }

  // The assistant's old subdomain, forwarded rather than left to 404.
  //
  // next.config.js redirects every old /myvow-ai path; a host cannot be
  // expressed there, so the equivalent for myvowai.<host> lives here. Anyone
  // holding an old link or DNS entry lands on the same page under the new
  // name, with the path and query intact.
  if (hostname.startsWith('myvowai.')) {
    const target = new URL(request.url)
    target.host = hostname.replace(/^myvowai\./, 'chatrestore.')
    // 308 so the method and body survive, and crossHostRedirect so the origin
    // does: this is the same host-to-host hop as the main-site forward below,
    // and NextResponse.redirect would strip it to a path the browser resolves
    // against the OLD host -- forwarding the retired name to itself, forever.
    return crossHostRedirect(target, 308)
  }

  // --- SUBDOMAIN ROUTING (Monolith) ---------------------------------------
  // Each product subdomain is served by rewriting into a path prefix on this
  // same app. `routePath` is where the request actually resolves, and it — not
  // `pathname` — is what the portal guards below must be matched against.
  const isCoachHost = hostname.startsWith('coach.')
  const isAiHost = hostname.startsWith('chatrestore.')

  let routePath = pathname
  let prefix: string | null = null

  if (
    isAiHost &&
    (!isSharedPath(pathname) || isChatRestoreOwnPath(pathname)) &&
    !isAssetPath(pathname)
  ) {
    prefix = '/ai'
  } else if (
    isCoachHost &&
    !isSharedPath(pathname) &&
    !isAssetPath(pathname) &&
    !pathname.startsWith('/coach')
  ) {
    // Shared paths (/auth, /register, /api, the legal pages) must be served
    // as-is on the coach subdomain, exactly as they are on the AI subdomain.
    // Without the isSharedPath guard, coach.<host>/auth/o/login was rewritten to
    // /coach/auth/o/login and 404'd -- so the coach portal's own login link, the
    // one shared in coach welcome emails, did not resolve on the coach host.
    prefix = '/coach'
  }

  if (prefix) {
    routePath = pathname === '/' ? prefix : `${prefix}${pathname}`
  }

  /**
   * The URL a subdomain request is rewritten to, query string included.
   *
   * `new URL(routePath, request.url)` drops the query, because routePath is a
   * pathname and a relative URL replaces the whole path-and-query of its base.
   * Every subdomain rewrite went through that, so every search parameter was
   * silently lost on chatrestore.<host> and coach.<host>: a referral code on
   * /signup?ref=..., a deep link on /login?callbackUrl=..., and -- once
   * ChatRestore started serving its own /verify-email -- the confirmation
   * token itself, which would have made confirming an address impossible on
   * the host the mail points at.
   *
   * Carrying `url.search` across is the fix. It is appended rather than taken
   * from a cloned nextUrl so the path substitution above stays the one place
   * that decides where a request resolves.
   */
  const rewriteUrl = () => new URL(`${routePath}${url.search}`, request.url)

  // A dashboard that belongs to the main site is redirected there rather than
  // 404ing inside a subdomain's tree. Needs NEXT_PUBLIC_APP_URL to know where
  // "there" is; without it the request falls through to the usual handling.
  if ((isAiHost || isCoachHost) && mainOnlyMatch(pathname)) {
    const mainUrl = mainSiteOrigin(hostname, request)
    const servedHere = isCoachHost && pathname.startsWith('/coach/provider-dashboard')
    if (mainUrl && !servedHere) {
      try {
        const target = new URL(pathname + url.search, mainUrl)
        if (target.host !== hostname) return crossHostRedirect(target)
      } catch {
        // A malformed NEXT_PUBLIC_APP_URL should not take the request down.
      }
    }
  }

  // The main domain does not serve either product's own tree directly.
  if (!isAiHost && isAiTree(pathname)) {
    return NextResponse.rewrite(new URL('/404', request.url))
  }
  if (
    !isCoachHost &&
    pathname.startsWith('/coach') &&
    !pathname.startsWith('/coach/provider-dashboard')
  ) {
    // The main domain still serves the coach *portal*; the marketing pages
    // live on the coach subdomain only.
    return NextResponse.rewrite(new URL('/404', request.url))
  }

  // Auth endpoints and webhooks are always reachable.
  if (pathname.startsWith('/api/auth') || pathname.startsWith('/api/webhooks')) {
    return NextResponse.next({ request: { headers: requestHeaders } })
  }

  const portal = PORTALS.find(
    (p) => routePath === p.prefix || routePath.startsWith(p.prefix + '/')
  )
  const isAdminApi = pathname.startsWith(ADMIN_API_PREFIX)

  if (!portal && !isAdminApi) {
    // Public route — but a subdomain request still has to be rewritten.
    return prefix
      ? NextResponse.rewrite(rewriteUrl(), {
          request: { headers: requestHeaders },
        })
      : NextResponse.next({ request: { headers: requestHeaders } })
  }

  const token = await getToken({ req: request })

  // --- Not signed in -------------------------------------------------------
  if (!token) {
    if (isAdminApi) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    // chatrestore.<host>/app is the product's front door: a signed-out
    // visitor sees the landing page there, and its sign-in hands them back.
    if (isAiHost && routePath === '/ai/app') {
      return NextResponse.rewrite(new URL('/ai/get-started', request.url), {
        request: { headers: requestHeaders },
      })
    }
    const loginUrl = new URL(portal!.login, request.url)
    loginUrl.searchParams.set('callbackUrl', pathname)
    return NextResponse.redirect(loginUrl)
  }

  const userRole = (token.role as string) || 'GUEST'
  const registryPage = registryPageFor(pathname, routePath, isAdminApi)
  const requiredRoles: readonly string[] = registryPage
    ? [...registryPage.portals, 'ADMIN', 'SUPER_ADMIN']
    : portal
      ? portal.roles
      : ['ADMIN', 'SUPER_ADMIN']

  // --- Role check ----------------------------------------------------------
  // A registry path is decided by membership alone. The rank comparison below
  // admits anyone at or above the lowest required level, and STAFF (4) outranks
  // VOLUNTEER (3): a page offered to ambassadors only would be open to every
  // staff member through it, though its portals do not name them. The rank
  // comparison stays for every other path; a registry page lists exactly who
  // may enter and means it.
  const userLevel = ROLE_HIERARCHY[userRole] ?? 0
  const requiredLevel = Math.min(...requiredRoles.map((r) => ROLE_HIERARCHY[r] ?? 0))
  const refused = registryPage
    ? !requiredRoles.includes(userRole)
    : !requiredRoles.includes(userRole) && userLevel < requiredLevel

  if (refused) {
    if (isAdminApi) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    console.warn(
      `Unauthorized access attempt: ${token.email} (${userRole}) tried to access ${pathname}`
    )
    return NextResponse.redirect(new URL('/unauthorized', request.url))
  }

  // --- Code second factor -------------------------------------------------
  // A password session alone is not enough to reach a dashboard. The gate
  // sends a six-digit code to the address the account already proved it
  // controls -- unless this browser is one the member asked us to remember,
  // which the gate itself checks before it sends anything.
  if (!token.loginVerified && !isStepUpExempt(pathname)) {
    if (isAdminApi) {
      return NextResponse.json({ error: 'Verification required' }, { status: 401 })
    }
    const gateUrl = new URL('/auth/verify', request.url)
    // Opaque marker, not the readable path: the gate URL must not announce the
    // dashboard it is about to open. Decoded and re-validated at /auth/welcome.
    const next = encodeNext(pathname)
    if (next) gateUrl.searchParams.set('next', next)
    return NextResponse.redirect(gateUrl)
  }

  // Contact address and phone are NOT gated at login. Everyone lands on their
  // dashboard straight after verification; the details are added or
  // edited in Settings whenever the member chooses. The requirement for paid
  // clients, ambassadors, coaches and staff is enforced at the paid/role action
  // itself (checkout, applications, staff onboarding), never here.

  return prefix
    ? NextResponse.rewrite(rewriteUrl(), {
        request: { headers: requestHeaders },
      })
    : NextResponse.next({ request: { headers: requestHeaders } })
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
}

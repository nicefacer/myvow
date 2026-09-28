// Routing, role authorisation, and the passkey second-factor gate.
import { NextRequest, NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { COMPANY } from '@/lib/company'
import { objectStoreOrigin } from '@/lib/storage/object-store-origin'
import { encodeNext } from '@/lib/callback-url'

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
    prefix: '/ai/app',
    login: '/auth/c/login',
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
 * The part of the admin API that staff are supposed to reach.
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
 * pastors could only be worked by administrators. This exception drops the
 * floor to STAFF for this subtree and nothing else, leaving each handler's own
 * gate as the thing that actually decides.
 *
 * /api/admin/escalations is here for the same reason and was missed the first
 * time. Its handler gates on the same STAFF_ROLES, and the list it serves --
 * cases the safety layer flagged, and the one endpoint anywhere that can mark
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
 * Matched as a path segment and never as a bare string prefix, so a future
 * /api/admin/reviewsomething does not inherit this audience by accident.
 */
const STAFF_API_PREFIXES = ['/api/admin/reviews', '/api/admin/escalations']

function isStaffApi(pathname: string): boolean {
  return STAFF_API_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))
}

/**
 * Paths that mean the same thing on every host, so a subdomain must serve them
 * as-is instead of rewriting them into its own prefix. Without this, signing in
 * from chatrestore.<host> would rewrite /auth/c/login to /ai/auth/c/login and 404.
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
  '/privacy',
  '/terms',
  '/refund',
]

function isSharedPath(pathname: string): boolean {
  return SHARED_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'))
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

/** True for `/ai` and anything beneath it, but not for e.g. `/aid`. */
function isAiTree(pathname: string): boolean {
  return pathname === '/ai' || pathname.startsWith('/ai/')
}

/**
 * Routes a signed-in-but-not-stepped-up user is still allowed to reach, so the
 * passkey gate itself is never caught by its own guard.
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
 * The ` https://*.<domain>` entry for `img-src`, or an empty string.
 *
 * MyVow serves images from its own host and from sibling subdomains (the coach
 * host and the AI host), so the allow-list needs the registrable domain. It is
 * DERIVED from the canonical origin rather than written here, because a
 * hardcoded domain is a silent failure: this directive named `*.myvow.app`
 * while the company owns `myvow.online`, so on the real site the entry matched
 * nothing and every subdomain image would have been blocked with no error
 * anywhere except a visitor's console.
 *
 * The registrable domain is taken as the last two labels. That is right for
 * `myvow.online` and for any subdomain of it; it would be wrong under a
 * multi-part public suffix such as `.co.uk`, which MyVow does not use. A
 * single-label host -- `localhost` in development -- has no subdomains to
 * allow, so it contributes nothing.
 */
function ownSubdomainImages(): string {
  const labels = COMPANY.siteHostname.split('.')
  if (labels.length < 2) return ''
  return ` https://*.${labels.slice(-2).join('.')}`
}

/**
 * Builds a per-request Content Security Policy.
 *
 * `script-src` needs no 'unsafe-inline' escape hatch because this app mounts
 * no third-party scripts: @stripe/stripe-js and @vercel/analytics are
 * installed but never imported, the Cap CAPTCHA is a bundled dynamic import,
 * and next/font/google self-hosts at build time. 'strict-dynamic' lets Next's
 * nonced bootstrap load the chunks it needs.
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
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    // Unsplash serves the blog and marketing imagery. It is a third party that
    // sees a visitor's IP and referring page, so it is scoped to images only
    // and must not be extended to any other directive.
    `img-src 'self' data: blob:${ownSubdomainImages()} https://images.unsplash.com${storageSrc}`,
    `media-src 'self' blob:${storageSrc}`,
    "font-src 'self'",
    `connect-src 'self'${storageSrc}`,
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

  // The assistant's old subdomain, forwarded rather than left to 404.
  //
  // next.config.js redirects every old /myvow-ai path; a host cannot be
  // expressed there, so the equivalent for myvowai.<host> lives here. Anyone
  // holding an old link or DNS entry lands on the same page under the new
  // name, with the path and query intact.
  if (hostname.startsWith('myvowai.')) {
    const target = new URL(request.url)
    target.host = hostname.replace(/^myvowai\./, 'chatrestore.')
    return NextResponse.redirect(target, 308)
  }

  // --- SUBDOMAIN ROUTING (Monolith) ---------------------------------------
  // Each product subdomain is served by rewriting into a path prefix on this
  // same app. `routePath` is where the request actually resolves, and it — not
  // `pathname` — is what the portal guards below must be matched against.
  const isCoachHost = hostname.startsWith('coach.')
  const isAiHost = hostname.startsWith('chatrestore.')

  let routePath = pathname
  let prefix: string | null = null

  if (isAiHost && !isSharedPath(pathname) && !isAssetPath(pathname)) {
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

  // A dashboard that belongs to the main site is redirected there rather than
  // 404ing inside a subdomain's tree. Needs NEXT_PUBLIC_APP_URL to know where
  // "there" is; without it the request falls through to the usual handling.
  if ((isAiHost || isCoachHost) && mainOnlyMatch(pathname)) {
    const mainUrl = process.env.NEXT_PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_SITE_URL
    const servedHere = isCoachHost && pathname.startsWith('/coach/provider-dashboard')
    if (mainUrl && !servedHere) {
      try {
        const target = new URL(pathname + url.search, mainUrl)
        if (target.host !== hostname) return NextResponse.redirect(target)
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
      ? NextResponse.rewrite(new URL(routePath, request.url), {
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
    const loginUrl = new URL(portal!.login, request.url)
    loginUrl.searchParams.set('callbackUrl', pathname)
    return NextResponse.redirect(loginUrl)
  }

  const userRole = (token.role as string) || 'GUEST'
  const requiredRoles: readonly string[] = portal
    ? portal.roles
    : isStaffApi(pathname)
      ? ['STAFF', 'ADMIN', 'SUPER_ADMIN']
      : ['ADMIN', 'SUPER_ADMIN']

  // --- Role check ----------------------------------------------------------
  const userLevel = ROLE_HIERARCHY[userRole] ?? 0
  const requiredLevel = Math.min(...requiredRoles.map((r) => ROLE_HIERARCHY[r] ?? 0))

  if (!requiredRoles.includes(userRole) && userLevel < requiredLevel) {
    if (isAdminApi) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    console.warn(
      `Unauthorized access attempt: ${token.email} (${userRole}) tried to access ${pathname}`
    )
    return NextResponse.redirect(new URL('/unauthorized', request.url))
  }

  // --- Passkey second factor ----------------------------------------------
  // A password session alone is not enough to reach a dashboard. The gate
  // enrols a passkey on first login, then verifies it on every later one.
  if (!token.passkeyVerified && !isStepUpExempt(pathname)) {
    if (isAdminApi) {
      return NextResponse.json({ error: 'Passkey verification required' }, { status: 401 })
    }
    const gateUrl = new URL('/auth/passkey', request.url)
    // Opaque marker, not the readable path: the gate URL must not announce the
    // dashboard it is about to open. Decoded and re-validated at /auth/welcome.
    const next = encodeNext(pathname)
    if (next) gateUrl.searchParams.set('next', next)
    return NextResponse.redirect(gateUrl)
  }

  // Contact address and phone are NOT gated at login. Everyone lands on their
  // dashboard straight after the passkey ceremony; the details are added or
  // edited in Settings whenever the member chooses. The requirement for paid
  // clients, ambassadors, coaches and staff is enforced at the paid/role action
  // itself (checkout, applications, staff onboarding), never here.

  return prefix
    ? NextResponse.rewrite(new URL(routePath, request.url), {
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

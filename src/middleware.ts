// Routing, role authorisation, and the passkey second-factor gate.
import { NextRequest, NextResponse } from 'next/server'
import { getToken } from 'next-auth/jwt'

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
    // The ChatGPT-style MyVow AI workspace, served at myvowai.<host>/app.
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
 * Paths that mean the same thing on every host, so a subdomain must serve them
 * as-is instead of rewriting them into its own prefix. Without this, signing in
 * from myvowai.<host> would rewrite /auth/c/login to /ai/auth/c/login and 404.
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
 * paths into its own prefix, so reaching one of these from myvowai.<host> would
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

export async function middleware(request: NextRequest) {
  const url = request.nextUrl
  const { pathname } = url
  const hostname = request.headers.get('host') || ''

  // --- SUBDOMAIN ROUTING (Monolith) ---------------------------------------
  // Each product subdomain is served by rewriting into a path prefix on this
  // same app. `routePath` is where the request actually resolves, and it — not
  // `pathname` — is what the portal guards below must be matched against.
  const isCoachHost = hostname.startsWith('coach.')
  const isAiHost = hostname.startsWith('myvowai.')

  let routePath = pathname
  let prefix: string | null = null

  if (isAiHost && !isSharedPath(pathname) && !isAssetPath(pathname)) {
    prefix = '/ai'
  } else if (isCoachHost && !pathname.startsWith('/coach') && !pathname.startsWith('/api')) {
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
    return NextResponse.next()
  }

  const portal = PORTALS.find(
    (p) => routePath === p.prefix || routePath.startsWith(p.prefix + '/')
  )
  const isAdminApi = pathname.startsWith(ADMIN_API_PREFIX)

  if (!portal && !isAdminApi) {
    // Public route — but a subdomain request still has to be rewritten.
    return prefix ? NextResponse.rewrite(new URL(routePath, request.url)) : NextResponse.next()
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
  const requiredRoles: readonly string[] = portal ? portal.roles : ['ADMIN', 'SUPER_ADMIN']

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
    gateUrl.searchParams.set('callbackUrl', pathname)
    return NextResponse.redirect(gateUrl)
  }

  return prefix ? NextResponse.rewrite(new URL(routePath, request.url)) : NextResponse.next()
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

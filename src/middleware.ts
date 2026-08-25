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

  // --- SUBDOMAIN ROUTING (Monolith) ---
  const isCoachHost = hostname.startsWith('coach.')

  if (isCoachHost) {
    if (!pathname.startsWith('/coach') && !pathname.startsWith('/api')) {
      return NextResponse.rewrite(new URL(`/coach${pathname}`, request.url))
    }
  } else if (pathname.startsWith('/coach') && !pathname.startsWith('/coach/provider-dashboard')) {
    // The main domain still serves the coach *portal*; the marketing pages
    // live on the coach subdomain only.
    return NextResponse.rewrite(new URL('/404', request.url))
  }

  // Auth endpoints and webhooks are always reachable.
  if (pathname.startsWith('/api/auth') || pathname.startsWith('/api/webhooks')) {
    return NextResponse.next()
  }

  const portal = PORTALS.find((p) => pathname === p.prefix || pathname.startsWith(p.prefix + '/'))
  const isAdminApi = pathname.startsWith(ADMIN_API_PREFIX)

  if (!portal && !isAdminApi) {
    return NextResponse.next() // public route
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

  return NextResponse.next()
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

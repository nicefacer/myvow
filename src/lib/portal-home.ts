/**
 * Where a signed-in user goes once both auth factors are satisfied.
 *
 * This has to account for the host. Each product subdomain rewrites unknown
 * paths into its own tree — chatrestore.<host>/client/dashboard becomes
 * /ai/client/dashboard — so sending a member there from the AI subdomain is a
 * 404, not a dashboard. Every subdomain serves exactly one dashboard, and that
 * is the only place a post-login redirect may land.
 */

import { safeCallbackPath } from '@/lib/callback-url'

export const ROLE_LABEL: Record<string, string> = {
  SUPER_ADMIN: 'Admin Dashboard',
  ADMIN: 'Admin Dashboard',
  STAFF: 'Staff Dashboard',
  COACH: 'Coach Dashboard',
  VOLUNTEER: 'Ambassador Dashboard',
  MEMBER: 'Member Dashboard',
}

const ROLE_HOME: Record<string, string> = {
  SUPER_ADMIN: '/admin',
  ADMIN: '/admin',
  STAFF: '/staff/dashboard',
  COACH: '/coach/provider-dashboard',
  VOLUNTEER: '/ambassador/dashboard',
  MEMBER: '/client/dashboard',
}

/** The single dashboard a product subdomain can serve, or null for the main site. */
export function hostHome(hostname: string): string | null {
  if (hostname.startsWith('chatrestore.')) return '/app'
  if (hostname.startsWith('coach.')) return '/coach/provider-dashboard'
  return null
}

/** The label to show for a subdomain's one dashboard. */
export function hostLabel(hostname: string): string | null {
  if (hostname.startsWith('chatrestore.')) return 'ChatRestore'
  if (hostname.startsWith('coach.')) return 'Coach Dashboard'
  return null
}

/**
 * Not a value any safe path can be: safeCallbackPath only ever returns its
 * input when that input starts with '/', so a returned sentinel means the
 * input was refused and can never mean "the input happened to be this".
 */
const REFUSED = 'callback-url-refused'

/**
 * A callbackUrl is only safe if it is a same-origin path.
 *
 * This defers to safeCallbackPath rather than carrying its own check. The
 * check it used to carry -- starts with '/', does not start with '//' --
 * accepted `/\evil.com`, which a browser normalises into `//evil.com` and
 * resolves to another origin: sign-in on the real domain, hand-off to an
 * attacker's. Two guards on the same value is how one of them ends up weaker
 * than the other, so there is now one.
 */
function isSafePath(value: string | null | undefined): value is string {
  return safeCallbackPath(value, REFUSED) !== REFUSED
}

/**
 * Resolve the post-login destination for a host, role and requested callback.
 *
 * `fallback` is the portal's own default — the member login page knows it
 * means /client/dashboard — and is used in place of the role map when given.
 */
export function resolveDestination(
  hostname: string,
  role: string,
  callbackUrl: string | null | undefined,
  fallback?: string
): string {
  const pinned = hostHome(hostname)

  if (pinned) {
    // Honour a callbackUrl only when it is inside the tree this host serves.
    if (isSafePath(callbackUrl) && (callbackUrl === pinned || callbackUrl.startsWith(`${pinned}/`))) {
      return callbackUrl
    }
    return pinned
  }

  if (isSafePath(callbackUrl)) return callbackUrl
  if (isSafePath(fallback)) return fallback
  return ROLE_HOME[role] ?? '/client/dashboard'
}

/**
 * Where a user lands AFTER both auth factors are satisfied, chosen by their
 * actual ROLE, not by which login page they happened to use.
 *
 * The bug this fixes: `resolveDestination` returns any safe `callbackUrl`
 * outright, so a COACH who signed in through the member login (callbackUrl
 * `/client/dashboard`) was dropped on the client dashboard. Here the role's own
 * home wins; a `callbackUrl` is honoured only when it is a deeper link INSIDE
 * that same role's portal (so a coach deep-link to a coach page still works,
 * but a generic/foreign callbackUrl never overrides the coach dashboard).
 *
 * Host pinning still applies first: a product subdomain serves exactly one
 * dashboard.
 */
export function landingDestination(
  hostname: string,
  role: string,
  callbackUrl: string | null | undefined
): string {
  const pinned = hostHome(hostname)
  if (pinned) {
    if (isSafePath(callbackUrl) && (callbackUrl === pinned || callbackUrl.startsWith(`${pinned}/`))) {
      return callbackUrl
    }
    return pinned
  }

  const home = ROLE_HOME[role] ?? '/client/dashboard'
  if (isSafePath(callbackUrl) && (callbackUrl === home || callbackUrl.startsWith(`${home}/`))) {
    return callbackUrl
  }
  return home
}

/** The label for whatever resolveDestination picked. */
export function resolveLabel(hostname: string, role: string): string {
  return hostLabel(hostname) ?? ROLE_LABEL[role] ?? 'your dashboard'
}

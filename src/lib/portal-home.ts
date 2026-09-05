/**
 * Where a signed-in user goes once both auth factors are satisfied.
 *
 * This has to account for the host. Each product subdomain rewrites unknown
 * paths into its own tree — chatrestore.<host>/client/dashboard becomes
 * /ai/client/dashboard — so sending a member there from the AI subdomain is a
 * 404, not a dashboard. Every subdomain serves exactly one dashboard, and that
 * is the only place a post-login redirect may land.
 */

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
 * A callbackUrl is only safe if it is a same-origin path. Anything protocol-
 * relative (`//evil.com`) or absolute would be an open redirect.
 */
function isSafePath(value: string | null | undefined): value is string {
  return !!value && value.startsWith('/') && !value.startsWith('//')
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

/** The label for whatever resolveDestination picked. */
export function resolveLabel(hostname: string, role: string): string {
  return hostLabel(hostname) ?? ROLE_LABEL[role] ?? 'your dashboard'
}

/**
 * Where each oversight role sees the group table, inside its own dashboard.
 *
 * Slice 23 moved the table off the standalone /oversight/groups page. That
 * page sat outside every dashboard because four roles share it, and the cost
 * landed on the person using it: a coach followed a sidebar link and watched
 * her sidebar disappear, which reads as a broken page and sends her looking
 * for what went wrong.
 *
 * Pure and dependency-free -- no next-auth, no Prisma -- so the completeness
 * rule is a unit test rather than something only a running app can reveal.
 * `./oversight.ts` keeps the access check, which needs both.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/**
 * Roles eligible for group oversight.
 *
 * Duplicated from `./oversight.ts` rather than imported, because importing it
 * would pull next-auth and Prisma into this pure module and undo the point of
 * splitting it. A test asserts the two lists agree, so they cannot drift.
 */
export const OVERSIGHT_ROUTE_ROLES = ['VOLUNTEER', 'COACH', 'ADMIN', 'SUPER_ADMIN'] as const

export type OversightRouteRole = (typeof OVERSIGHT_ROUTE_ROLES)[number]

/**
 * A total map rather than a switch with a default, so adding a role to the
 * eligible list without giving it a destination is a compile error instead of
 * a silent 404 at the redirect.
 */
export const OVERSIGHT_DASHBOARD_HREF: Record<OversightRouteRole, string> = {
  COACH: '/coach/provider-dashboard/group-oversight',
  VOLUNTEER: '/ambassador/dashboard/group-oversight',
  ADMIN: '/admin/group-oversight',
  SUPER_ADMIN: '/admin/group-oversight',
}

/** The in-dashboard destination for a role, or null when it has none. */
export function oversightHrefFor(role: string | null | undefined): string | null {
  if (typeof role !== 'string') return null
  if (!(OVERSIGHT_ROUTE_ROLES as readonly string[]).includes(role)) return null
  return OVERSIGHT_DASHBOARD_HREF[role as OversightRouteRole]
}

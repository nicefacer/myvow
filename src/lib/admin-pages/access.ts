import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { grantedPageKeys } from '@/lib/admin-pages/grants'
import { adminPageByKey } from '@/lib/admin-pages/registry'

/**
 * Whether a person may open an admin page: the account being live and, for
 * everyone below ADMIN, their portal being one the page is offered to and an
 * admin having put their name on it.
 *
 * Nothing in this file is cached, and nothing should be. Not React `cache()`,
 * not `unstable_cache`, not a module-level map. Each is an obvious saving on a
 * check that runs on every admin page load and every admin API call, and each
 * would keep answering yes after the grant was revoked: a revocation has to
 * stop working on the next page load, not at the next sign-in. The cost of
 * leaving the cache out is two small indexed reads; the cost of putting it in
 * is access that outlives the decision to take it away.
 */

/** ADMIN and SUPER_ADMIN hold every admin page by role. */
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN']

/**
 * Whether `user` may open the admin page `pageKey`.
 *
 * Only `user.id` is used. The role is read from the database in the same query
 * as the account's status, and the decision is made on that, never on the role
 * the caller passes. A role handed in by an API handler comes from the session
 * token, which a demotion does not touch until the person signs in again, so
 * trusting it would let a demoted administrator keep the admin shortcut -- an
 * authorisation fact outliving the change to it, the same failure the absence
 * of caching below exists to prevent. The `role` on the argument is kept so the
 * callers' shape does not change; it is not consulted.
 */
export async function canOpenAdminPage(
  user: { id: string; role: string },
  pageKey: string
): Promise<boolean> {
  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: { status: true, role: true },
  })

  // A grant is a row; it says nothing about the account holding it. Suspending
  // or banning someone, or deleting their account, leaves their grant rows
  // standing -- setGrantedPages does not refuse such a target and nothing sweeps
  // them -- so without this check the person keeps every admin page they were
  // ever given. It sits ahead of the role shortcut on purpose: a banned
  // administrator has no business in an admin page either.
  if (account?.status !== 'ACTIVE') return false

  if (ADMIN_ROLES.includes(account.role)) return true

  // A page whose guard does not enforce a grant has nothing behind it that
  // honours one, so a grant row on it must not be reported as access. Rows on
  // such pages can exist: a page that was wired and then withdrawn, as payroll
  // was, one written straight to the table, or the case queue, which middleware
  // admits (`wired`) while its own guard still admits every STAFF member by role.
  // Keyed on `grantEnforced`, not `wired`: answering yes for the queue would claim
  // an enforcement the page does not make. Middleware refuses unwired entries too,
  // but it is only the outer filter; this is the check that decides, and a caller
  // that asks it directly (a dashboard tile, say) must get the same answer.
  // Admins are unaffected: they hold every page by role, above.
  if (adminPageByKey(pageKey)?.grantEnforced !== true) return false

  // The page has to be offered to the person's portal as well as granted to
  // them. setGrantedPages does not check this, so a grant row can exist for a
  // volunteer on a staff-only page, and middleware refusing it at the door is
  // only the outer filter: this is the check that decides. It is also what
  // keeps a MEMBER or COACH out, since no page lists either, rather than a
  // second list of roles to keep in step with the registry. A key the registry
  // does not know lists no portal, so it opens for nobody below ADMIN.
  const portals: readonly string[] = adminPageByKey(pageKey)?.portals ?? []
  if (!portals.includes(account.role)) return false

  // Compared by key, so a grant on one page opens that page and no other.
  return (await grantedPageKeys(user.id)).includes(pageKey)
}

/**
 * For a server component: the signed-in user if they may open `pageKey`,
 * otherwise a redirect.
 *
 * Sends the caller to /unauthorized rather than 404ing, as the review queue
 * does for a signed-in caller outside its audience, so staff who lack a page
 * are told so instead of being left to wonder whether it exists.
 */
export async function requireAdminPage(pageKey: string) {
  const user = await requireUser('/auth/s/login')
  if (!(await canOpenAdminPage(user, pageKey))) redirect('/unauthorized')
  return user
}

/**
 * For an API handler: the id of the person making the request if they may open
 * `pageKey`, or null.
 *
 * Returns null rather than redirecting or throwing, so a handler answers a
 * refusal in the same 401 shape it already uses for an anonymous caller. A
 * database failure is not a refusal and is left to throw, for the handler's own
 * error path to turn into a 500.
 */
export async function adminPageActorFrom(
  session: unknown,
  pageKey: string
): Promise<string | null> {
  const user = (session as { user?: { id?: string; role?: string } } | null)?.user
  // Only the id is taken from the session. The role it carries is as old as the
  // sign-in, so canOpenAdminPage reads the live one instead; the id is what the
  // handler writes as the actor on whatever it goes on to do.
  if (!user?.id) return null
  return (await canOpenAdminPage({ id: user.id, role: user.role ?? '' }, pageKey)) ? user.id : null
}

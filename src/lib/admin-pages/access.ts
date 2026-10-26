import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { grantedPageKeys } from '@/lib/admin-pages/grants'

/**
 * Whether a person may open an admin page: the role floor, the account being
 * live, and -- for everyone below ADMIN -- an admin having put their name on it.
 *
 * Nothing in this file is cached, and nothing should be. Not React `cache()`,
 * not `unstable_cache`, not a module-level map. Each is an obvious saving on a
 * check that runs on every admin page load and every admin API call, and each
 * would keep answering yes after the grant was revoked: a revocation has to
 * stop working on the next page load, not at the next sign-in. The cost of
 * leaving the cache out is two small indexed reads; the cost of putting it in
 * is access that outlives the decision to take it away.
 */

/**
 * ADMIN and SUPER_ADMIN hold every admin page by role. Everyone else needs a
 * grant, and only the two roles middleware lets through to registry paths can
 * use one.
 */
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN']
const GRANTABLE_ROLES = ['STAFF', 'VOLUNTEER']

/**
 * Whether `user` may open the admin page `pageKey`.
 *
 * `role` is taken from the caller (the session) and `id` is what is looked up,
 * so the question is asked of the database for the account's standing but of
 * the session for its role -- the same trust the rest of the admin surface
 * places in the session role.
 */
export async function canOpenAdminPage(
  user: { id: string; role: string },
  pageKey: string
): Promise<boolean> {
  // A grant is a row; it says nothing about the account holding it. Suspending
  // or banning someone, or deleting their account, leaves their grant rows
  // standing -- setGrantedPages does not refuse such a target and nothing sweeps
  // them -- so without this check the person keeps every admin page they were
  // ever given. It sits ahead of the role shortcut on purpose: a banned
  // administrator has no business in an admin page either.
  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: { status: true },
  })
  if (account?.status !== 'ACTIVE') return false

  if (ADMIN_ROLES.includes(user.role)) return true

  // A MEMBER with a grant row stays out. Middleware admits only these roles to
  // a registry path, and a row in admin_page_grants must not be a way round
  // that: the guard agrees with the door rather than relying on it.
  if (!GRANTABLE_ROLES.includes(user.role)) return false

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
  // Both are required, as in staffUserIdFrom: the id is what the handler writes
  // as the actor on whatever it goes on to do.
  if (!user?.id || !user.role) return null
  return (await canOpenAdminPage({ id: user.id, role: user.role }, pageKey)) ? user.id : null
}

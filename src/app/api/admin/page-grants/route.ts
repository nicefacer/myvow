import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { GrantsError, grantedPageKeys, setGrantedPages } from '@/lib/admin-pages/grants'
import { ADMIN_PAGES, adminPageByKey, type AdminPagePortal } from '@/lib/admin-pages/registry'

/**
 * Hands admin pages to individual staff members and ambassadors.
 *
 * ADMIN and SUPER_ADMIN only, and the route is not itself in the registry: a
 * page that could grant pages could grant itself, which is the one access an
 * administrator must not be able to delegate by accident.
 *
 * setGrantedPages is storage and already refuses a key the registry does not
 * list. What it cannot know is whether the *person* may hold the page, so those
 * checks live here, and only ever on grants being added. Taking a grant away is
 * allowed: a suspended account or a demoted staff member is exactly where stale
 * grants turn up, and refusing the revocation would make them impossible to
 * clean up. "Always" holds for a request that adds nothing. One that also adds a
 * key is refused whole, so a stale grant is cleared by sending the set without
 * the new key, not alongside it.
 */

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN']

// The portal a role opens is the role's own name for STAFF and VOLUNTEER. Read
// from the registry so a third portal added there is a role this route accepts
// without a second list to keep in step.
const PORTAL_ROLES: ReadonlySet<string> = new Set(ADMIN_PAGES.flatMap((p) => p.portals))

const PORTAL_NOUN: Record<AdminPagePortal, string> = { STAFF: 'staff', VOLUNTEER: 'ambassadors' }

const bodySchema = z.object({
  userId: z.string().min(1),
  pageKeys: z.array(z.string()),
})

function refuse(error: string, status: number) {
  return NextResponse.json({ error }, { status })
}

/**
 * The signed-in administrator's id, or null.
 *
 * The role and status come from the database, never from the token. A token
 * minted before a demotion or a suspension still says ADMIN, and this route
 * mints access.
 */
async function requireAdmin(): Promise<string | null> {
  const session = await getServerSession(authOptions)
  const id = (session?.user as { id?: string } | undefined)?.id
  if (!id) return null
  const account = await prisma.user.findUnique({ where: { id }, select: { role: true, status: true } })
  if (!account || account.status !== 'ACTIVE' || !ADMIN_ROLES.includes(account.role)) return null
  return id
}

/**
 * Why `target` may not be given `pageKeys`, in words the admin panel can show.
 * Null when they may.
 *
 * The role is checked before the page because `User.isStaff` is a separate
 * column from `role`: /admin/staff lists by the flag, so a MEMBER with the flag
 * set can be picked from that list and would then be bounced by middleware for
 * good. Without a message naming the role, the save would look like it worked.
 */
function refusalFor(target: { role: string; status: string }, pageKeys: string[]): string | null {
  if (target.status !== 'ACTIVE') {
    return `This account is ${target.status}. Pages can only be granted to active accounts.`
  }
  if (ADMIN_ROLES.includes(target.role)) {
    return 'This person is an administrator and already holds every admin page through their role.'
  }
  if (!PORTAL_ROLES.has(target.role)) {
    return `This account's role is ${target.role}, which cannot open /admin. Only staff and ambassador accounts can be given pages; change their role first, because the staff flag alone does not give access.`
  }

  // A key the registry does not know is left for setGrantedPages to refuse.
  const wrongPortal = pageKeys
    .map((key) => adminPageByKey(key))
    .filter((page) => page && !page.portals.includes(target.role as AdminPagePortal))
  if (wrongPortal.length > 0) {
    const names = wrongPortal.map((p) => p!.label).join(', ')
    const offered = [...new Set(wrongPortal.flatMap((p) => p!.portals))].map((p) => PORTAL_NOUN[p])
    return `${names} can only be given to ${offered.join(' or ')}, and this account's role is ${target.role}.`
  }

  // A page middleware does not admit yet. The grant would open nothing today
  // and then go live the day the page is wired, with nobody having decided it:
  // an access change that arrives as a side effect of unrelated work. The panel
  // never lists these, so this closes the path that skips the panel.
  //
  // This keys on `wired`, not `grantEnforced`, and that is a choice: the case
  // queue is wired but not enforced, and the deploy-day sequence assigns it to
  // its reviewers (by API, as the panel does not offer it) before the gate
  // flips. Refusing it here would leave nobody holding it on the day it does.
  const dormant = pageKeys.map((key) => adminPageByKey(key)).filter((page) => page && !page.wired)
  if (dormant.length > 0) {
    const names = dormant.map((p) => p!.label).join(', ')
    return `${names} cannot be granted yet: the page does not honour grants, so a grant would open nothing now and switch on without anyone deciding when the page is wired.`
  }
  return null
}

function findTarget(userId: string) {
  return prisma.user.findUnique({ where: { id: userId }, select: { role: true, status: true } })
}

export async function GET(request: Request) {
  if (!(await requireAdmin())) return refuse('Only an administrator can manage page access.', 401)

  const userId = new URL(request.url).searchParams.get('userId')
  if (!userId) return refuse('userId is required.', 400)

  const target = await findTarget(userId)
  if (!target) return refuse('That person was not found.', 404)

  // Pages whose guard enforces a grant, for this person's portal only: any other
  // would be a checkbox that grants nothing, and unticking one would record a
  // revocation that closes nothing. That is why this keys on `grantEnforced` and
  // not `wired`: the case queue is wired and still admits every STAFF member by
  // role. A page for the other portal would be one the PUT refuses. Only what a
  // checkbox renders is sent, not the registry's routing detail.
  // A person PUT refuses every add for gets none either: ticking a box that is
  // always answered with an error is a worse panel than an empty one.
  const pages =
    target.status !== 'ACTIVE'
      ? []
      : ADMIN_PAGES.filter((p) => p.grantEnforced && p.portals.includes(target.role as AdminPagePortal)).map(
          ({ key, label, description }) => ({ key, label, description })
        )

  return NextResponse.json({ pages, granted: await grantedPageKeys(userId) })
}

export async function PUT(request: Request) {
  const actorId = await requireAdmin()
  if (!actorId) return refuse('Only an administrator can manage page access.', 401)

  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return refuse('Send a userId and a pageKeys list of page keys.', 400)
  const { userId, pageKeys } = parsed.data

  const target = await findTarget(userId)
  if (!target) return refuse('That person was not found.', 404)

  const held = await grantedPageKeys(userId)
  const added = pageKeys.filter((key) => !held.includes(key))
  if (added.length > 0) {
    const refusal = refusalFor(target, added)
    if (refusal) return refuse(refusal, 400)
  }

  try {
    return NextResponse.json(await setGrantedPages({ userId, pageKeys, actorId, expectedHeld: held }))
  } catch (err) {
    if (err instanceof GrantsError) {
      // The request was well-formed and lost a race, not a mistake: 409 tells
      // the panel to reload and look again rather than to fix its input.
      if (err.code === 'HELD_SET_CHANGED') {
        return refuse("This person's pages were changed by someone else while you were saving. Reload and try again.", 409)
      }
      return refuse(err.message, 400)
    }
    throw err
  }
}

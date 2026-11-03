/**
 * The signed-in member, for a workspace page.
 *
 * Middleware already guards /ai/app behind ChatRestore's own front door and
 * the code step-up; this is the second check that also hands the page the
 * record it needs to render the sidebar.
 *
 * '/signup', matching the /ai/app portal in src/middleware.ts and the
 * workspace page beside this one. Never the member portal's /auth/c/login --
 * somebody whose session lapsed while looking at their library came in through
 * ChatRestore and should land back there, not in the membership. And /signup
 * rather than /login because this host only ever shows a guarded path to
 * someone signed out, so most of the people arriving here have no account to
 * sign in with; /signup links to /login for the ones who do.
 *
 * Kept in step with that portal deliberately. Two guards on one tree
 * disagreeing about where a turned-away visitor goes is how one of them starts
 * sending people somewhere nobody intended.
 *
 * Plain ASCII only, like the rest of this repository.
 */

import { requireUser } from '@/lib/session'
import { withRls } from '@/lib/rls'

export interface WorkspacePageUser {
  id: string
  role: string
  firstName: string
  lastName: string
  tier: string
}

export async function workspacePageUser(): Promise<WorkspacePageUser> {
  const user = await requireUser('/signup')

  // covenant_subscriptions is a Phase-1 RLS table, so it is read through the
  // restricted role scoped to this user, exactly as the chat page reads it.
  const subscription = await withRls(user.id, user.role, (tx) =>
    tx.covenantSubscription.findUnique({ where: { userId: user.id }, select: { tier: true } })
  )

  return {
    id: user.id,
    role: user.role,
    firstName: user.firstName,
    lastName: user.lastName,
    tier: subscription?.tier ?? 'FREE',
  }
}

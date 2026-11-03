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
import { getUserPlan } from '@/lib/plans'

export interface WorkspacePageUser {
  id: string
  role: string
  firstName: string
  lastName: string
  /** From the sealed identity record, not off User. A self-read, never a reveal. */
  email: string
  /**
   * The RESOLVED plan, not the raw subscription tier.
   *
   * getUserPlan runs resolvePlan, which takes the higher of the billed tier
   * and any comp or referral floor. Reading covenant_subscriptions.tier
   * directly would show a comped member "Free" in the sidebar while the
   * settings page -- which does resolve it -- showed them the plan they
   * actually have. One number, one source.
   */
  tier: string
}

export async function workspacePageUser(): Promise<WorkspacePageUser> {
  const user = await requireUser('/signup')

  const plan = await getUserPlan(user.id)

  return {
    id: user.id,
    role: user.role,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    tier: plan,
  }
}

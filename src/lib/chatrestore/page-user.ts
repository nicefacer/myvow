/**
 * The signed-in member, for a workspace page.
 *
 * Middleware already guards /ai/app behind ChatRestore's own login and the
 * code step-up; this is the second check that also hands the page the record
 * it needs to render the sidebar. The login path is ChatRestore's '/login' and
 * not the member portal's, matching the /ai/app portal in src/middleware.ts:
 * someone whose session expired while looking at their library should land
 * back on the door they came in through.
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
  const user = await requireUser('/login')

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

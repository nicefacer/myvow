import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { requireUser } from '@/lib/session'
import { Workspace } from '@/components/ai/Workspace'
import { CLOSED_STATUSES, isCounselingClosed } from '@/lib/closed-conversation'
import { getUserPlan } from '@/lib/plans'

export const metadata = { title: 'ChatRestore' }

export const dynamic = 'force-dynamic'

/**
 * The ChatRestore workspace.
 *
 * Middleware already guards /ai/app behind ChatRestore's own sign-up and the
 * code step-up; requireUser is the second check that also hands us the record.
 *
 * It sends anyone it turns away to /signup, not to the member login: this is
 * ChatRestore's host, and somebody who reaches the workspace without an
 * account has not asked for the MyVow membership. The sign-up page carries a
 * sign-in link for anyone who does already have one.
 */
export default async function AiWorkspacePage() {
  const user = await requireUser('/signup')

  // Closed counseling (a panic or a safety lock) lists nothing: thread titles
  // are generated from the member's first message, so the sidebar alone would
  // tell whoever holds the phone what she has been asking. The Workspace opens
  // on the crisis screen instead, and its code unlock fetches the list.
  const locked = await isCounselingClosed(user.id)

  // ai_conversations and covenant_subscriptions are Phase-1 RLS tables
  // (Slice 7); read through the restricted app role, scoped to this user.
  const [conversations, plan] = await Promise.all([
    locked
      ? Promise.resolve([])
      : withRls(user.id, user.role, (tx) =>
          tx.aiConversation.findMany({
            // The status filter as well, for a thread closed after the check.
            where: { userId: user.id, status: { notIn: CLOSED_STATUSES } },
            orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
            take: 100,
            // contextClass because the sidebar's active thread decides who the
            // answers on screen are addressed to -- a coach's thread is not
            // about their own marriage. See practitionerLabels.
            select: {
              id: true,
              title: true,
              model: true,
              mode: true,
              pinned: true,
              contextClass: true,
              updatedAt: true,
            },
          })
        ),
    // The RESOLVED plan, not the raw subscription tier: resolvePlan takes the
    // higher of the billed tier and any comp or referral floor, so a comped
    // member sees in this sidebar the same plan the settings page shows them.
    // Reading covenant_subscriptions.tier here showed them "Free" while
    // /app/settings showed them Covenant Stander.
    getUserPlan(user.id),
  ])

  return (
    <Workspace
      user={{
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        tier: plan,
        // Decides whether the sidebar offers the way back to the admin back
        // office. From the database record requireUser returned, not the token.
        role: user.role,
      }}
      initialConversations={conversations.map((c) => ({
        ...c,
        updatedAt: c.updatedAt.toISOString(),
      }))}
      locked={locked}
    />
  )
}

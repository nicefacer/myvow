import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { requireUser } from '@/lib/session'
import { Workspace } from '@/components/ai/Workspace'
import { CLOSED_STATUSES, isCounselingClosed } from '@/lib/closed-conversation'

export const metadata = { title: 'ChatRestore' }

export const dynamic = 'force-dynamic'

/**
 * The ChatRestore workspace.
 *
 * Middleware already guards /ai/app behind the member login and the code
 * step-up; requireUser is the second check that also hands us the record.
 */
export default async function AiWorkspacePage() {
  const user = await requireUser('/auth/c/login')

  // Closed counseling (a panic or a safety lock) lists nothing: thread titles
  // are generated from the member's first message, so the sidebar alone would
  // tell whoever holds the phone what she has been asking. The Workspace opens
  // on the crisis screen instead, and its code unlock fetches the list.
  const locked = await isCounselingClosed(user.id)

  // ai_conversations and covenant_subscriptions are Phase-1 RLS tables
  // (Slice 7); read through the restricted app role, scoped to this user.
  const [conversations, subscription] = await Promise.all([
    locked
      ? Promise.resolve([])
      : withRls(user.id, user.role, (tx) =>
          tx.aiConversation.findMany({
            // The status filter as well, for a thread closed after the check.
            where: { userId: user.id, status: { notIn: CLOSED_STATUSES } },
            orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
            take: 100,
            select: { id: true, title: true, model: true, mode: true, pinned: true, updatedAt: true },
          })
        ),
    withRls(user.id, user.role, (tx) =>
      tx.covenantSubscription.findUnique({
        where: { userId: user.id },
        select: { tier: true },
      })
    ),
  ])

  return (
    <Workspace
      user={{
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        tier: subscription?.tier ?? 'FREE',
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

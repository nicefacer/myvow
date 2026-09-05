import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { Workspace } from '@/components/ai/Workspace'

export const metadata = { title: 'ChatRestore' }

export const dynamic = 'force-dynamic'

/**
 * The ChatRestore workspace.
 *
 * Middleware already guards /ai/app behind the member login and the passkey
 * step-up; requireUser is the second check that also hands us the record.
 */
export default async function AiWorkspacePage() {
  const user = await requireUser('/auth/c/login')

  const [conversations, subscription] = await Promise.all([
    prisma.aiConversation.findMany({
      where: { userId: user.id },
      orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
      take: 100,
      select: { id: true, title: true, model: true, mode: true, pinned: true, updatedAt: true },
    }),
    prisma.covenantSubscription.findUnique({
      where: { userId: user.id },
      select: { tier: true },
    }),
  ])

  return (
    <Workspace
      user={{
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        tier: subscription?.tier ?? 'FREE',
      }}
      initialConversations={conversations.map((c) => ({
        ...c,
        updatedAt: c.updatedAt.toISOString(),
      }))}
    />
  )
}

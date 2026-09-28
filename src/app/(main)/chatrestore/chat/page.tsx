import React from 'react'
import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { hasActivePlatformConsent } from '@/lib/consent'
import { requiresReentry } from '@/lib/reentry'
import { resumeConversation } from '@/lib/conversation-resume'
import { defaultContextClassFor } from '@/lib/ai-chat-crypto'
import { encodeNext } from '@/lib/callback-url'
import { ChatSessionContainer } from '@/components/chatrestore/ChatSessionContainer'

/**
 * The chat screen, behind three gates.
 *
 * Signed in, then consented, then -- only if the user previously fled this
 * screen with the panic control -- a fresh passkey assertion. The first two
 * mirror what /api/chatrestore/chat enforces, so the UI never renders a surface
 * the API would refuse.
 *
 * The passkey check reads User.passkeyVerifiedAt rather than the session
 * token, because the token carries only a boolean and the question here is how
 * *recently* the factor was satisfied.
 */
export const dynamic = 'force-dynamic'

export default async function MyVowAISessionPage() {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) redirect('/auth/c/login?callbackUrl=/chatrestore/chat')

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, role: true, subjectId: true, passkeyVerifiedAt: true },
  })
  if (!user?.subjectId) redirect('/auth/c/login?callbackUrl=/chatrestore/chat')

  if (!(await hasActivePlatformConsent(user.subjectId))) redirect('/chatrestore/consent')

  // Most recently suspended thread, if any. Only a suspended one is gated:
  // the passkey tap is the price of reopening something the user fled, not of
  // ordinary use.
  const suspended = await withRls(user.id, user.role, (tx) =>
    tx.aiConversation.findFirst({
      where: { userId: user.id, status: 'SUSPENDED_BY_USER' },
      orderBy: { suspendedAt: 'desc' },
      select: { id: true, status: true },
    })
  )

  if (requiresReentry(suspended, user.passkeyVerifiedAt?.getTime() ?? null)) {
    // Opaque marker instead of the readable path, matching every other step-up.
    redirect(`/auth/passkey?next=${encodeNext('/chatrestore/chat')}`)
  }

  // Past the gate the user has proved it is them, so the threads are theirs
  // again. Without this the rows stay SUSPENDED_BY_USER forever and the
  // passkey ceremony fires on every visit once the window lapses. Reactivated
  // before resolving what to resume, so the thread they fled is a candidate.
  //
  // Every suspended thread, not only the newest: a panic with no thread id
  // suspends all of them, one passkey proves the same thing for all of them,
  // and the chat route refuses to answer while ANY thread is still closed
  // (src/lib/closed-conversation.ts). Reopening only one would send a member
  // who has just re-authenticated straight into the crisis screen. Safety
  // locks are left alone -- this page does not gate them, so it has not
  // earned the right to lift them; /api/chatrestore/unlock does that.
  if (suspended) {
    await withRls(user.id, user.role, (tx) =>
      tx.aiConversation.updateMany({
        where: { userId: user.id, status: 'SUSPENDED_BY_USER' },
        data: { status: 'ACTIVE', suspendedAt: null },
      })
    )
  }

  // A safety lock is not gated above, and a panic that is still inside a
  // fresh passkey window has just been lifted -- so what reaches here may
  // still be closed. resumeConversation then returns no id and no history,
  // and the container opens on the crisis screen, whose passkey is the way
  // back. Before, this loaded a locked thread's history into the page.
  const resumed = await resumeConversation(
    user.id,
    user.role,
    defaultContextClassFor(user.role)
  )

  return (
    <ChatSessionContainer
      key={resumed.id ?? 'closed'}
      conversationId={resumed.id ?? undefined}
      initialMessages={resumed.messages}
      locked={resumed.closed}
    />
  )
}

import React from 'react'
import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { hasActivePlatformConsent } from '@/lib/consent'
import { requiresReentry } from '@/lib/reentry'
import { reopenAfterStepUp } from '@/lib/panic'
import { stepUpUrl, RESUME_PARAM, RESUME_UNLOCK } from '@/lib/step-up-url'
import { resumeConversation } from '@/lib/conversation-resume'
import { defaultContextClassFor } from '@/lib/ai-chat-crypto'
import { ChatSessionContainer } from '@/components/chatrestore/ChatSessionContainer'

/**
 * The chat screen, behind three gates.
 *
 * Signed in, then consented, then -- only if the user previously fled this
 * screen with the panic control -- a fresh verification code. The first two
 * mirror what /api/chatrestore/chat enforces, so the UI never renders a surface
 * the API would refuse.
 *
 * The step-up check reads User.stepUpVerifiedAt rather than the session
 * token, because the token carries only a boolean and the question here is how
 * *recently* the factor was satisfied. It is the step-up stamp and not the
 * login one on purpose: a remembered browser satisfies the login factor, and
 * must never be enough to reopen a conversation the member fled.
 *
 * `?resume=unlock` is how the crisis screen comes back from the code gate. It
 * asks this page to reopen what a safety lock closed; the server decides, from
 * the stamp on the member's own row, and then redirects to the clean URL so a
 * reload cannot spend the same marker twice.
 */
export const dynamic = 'force-dynamic'

export default async function MyVowAISessionPage({
  searchParams,
}: {
  searchParams: Promise<{ [RESUME_PARAM]?: string | string[] }>
}) {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) redirect('/auth/c/login?callbackUrl=/chatrestore/chat')

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, role: true, subjectId: true, stepUpVerifiedAt: true },
  })
  if (!user?.subjectId) redirect('/auth/c/login?callbackUrl=/chatrestore/chat')

  if (!(await hasActivePlatformConsent(user.subjectId))) redirect('/chatrestore/consent')

  // Back from the code gate on behalf of the crisis screen. A safety lock is
  // not gated below -- this page has not earned the right to lift one -- so the
  // reopening happens here, once, and only if the stamp on the member's own
  // row says a code was entered inside the window. Either way the marker is
  // spent by the redirect: a reload must not replay it.
  const { [RESUME_PARAM]: resume } = await searchParams
  if (resume === RESUME_UNLOCK) {
    await reopenAfterStepUp(user.id)
    redirect('/chatrestore/chat')
  }

  // Most recently suspended thread, if any. Only a suspended one is gated:
  // the code is the price of reopening something the user fled, not of
  // ordinary use.
  const suspended = await withRls(user.id, user.role, (tx) =>
    tx.aiConversation.findFirst({
      where: { userId: user.id, status: 'SUSPENDED_BY_USER' },
      orderBy: { suspendedAt: 'desc' },
      select: { id: true, status: true },
    })
  )

  if (requiresReentry(suspended, user.stepUpVerifiedAt?.getTime() ?? null)) {
    // The step-up mode of the code page, which never consults a remembered
    // browser. stepUpUrl carries the opaque marker, not the readable path.
    redirect(stepUpUrl('/chatrestore/chat'))
  }

  // Past the gate the user has proved it is them, so the threads are theirs
  // again. Without this the rows stay SUSPENDED_BY_USER forever and the
  // code page appears on every visit once the window lapses. Reactivated
  // before resolving what to resume, so the thread they fled is a candidate.
  //
  // Every suspended thread, not only the newest: a panic with no thread id
  // suspends all of them, one code proves the same thing for all of them,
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
  // fresh step-up window has just been lifted -- so what reaches here may
  // still be closed. resumeConversation then returns no id and no history,
  // and the container opens on the crisis screen, whose code is the way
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

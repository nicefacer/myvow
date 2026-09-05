import React from 'react'
import { redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { hasActivePlatformConsent } from '@/lib/consent'
import { requiresReentry } from '@/lib/reentry'
import { resumeConversation } from '@/lib/conversation-resume'
import { defaultContextClassFor } from '@/lib/ai-chat-crypto'
import { ChatInterface } from '@/components/chatrestore/ChatInterface'
import { PanicAnchor } from '@/components/chatrestore/PanicAnchor'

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
  const suspended = await prisma.aiConversation.findFirst({
    where: { userId: user.id, status: 'SUSPENDED_BY_USER' },
    orderBy: { suspendedAt: 'desc' },
    select: { id: true, status: true },
  })

  if (requiresReentry(suspended, user.passkeyVerifiedAt?.getTime() ?? null)) {
    redirect('/auth/passkey?callbackUrl=/chatrestore/chat')
  }

  // Past the gate the user has proved it is them, so the thread is theirs
  // again. Without this the row stays SUSPENDED_BY_USER forever and the
  // passkey ceremony fires on every visit once the window lapses. Reactivated
  // before resolving what to resume, so the thread they fled is a candidate.
  if (suspended) {
    await prisma.aiConversation.updateMany({
      where: { id: suspended.id, userId: user.id, status: 'SUSPENDED_BY_USER' },
      data: { status: 'ACTIVE', suspendedAt: null },
    })
  }

  const { id: conversationId, messages } = await resumeConversation(
    user.id,
    user.role,
    defaultContextClassFor(user.role)
  )

  return (
    <div className="bg-slate-100 min-h-screen py-8">
      <div className="container mx-auto px-4">
        <ChatInterface conversationId={conversationId} initialMessages={messages} />
      </div>
      {/*
        No conversationId: a panic suspends every ACTIVE thread this user has.
        Passing the id resolved above would be wrong twice over -- it names an
        already-suspended thread, which suspendConversations filters out by
        status, so the panic would silently suspend nothing at all.
      */}
      <PanicAnchor />
    </div>
  )
}

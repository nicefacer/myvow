import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowUpRight, Sparkles } from 'lucide-react'
import { ChatInterface } from '@/components/chatrestore/ChatInterface'
import { resumeConversation } from '@/lib/conversation-resume'
import { defaultContextClassFor } from '@/lib/ai-chat-crypto'
import { requireUser } from '@/lib/session'

export const metadata: Metadata = {
  title: 'ChatRestore · MyVow',
  description: 'Your scripture-anchored AI companion.',
}

export const dynamic = 'force-dynamic'

export default async function DashboardMyVowAIPage() {
  const user = await requireUser('/auth/a/login')

  // A thread id is what makes turns persist: without one the chat route
  // writes nothing, so there is never anything to come back to.
  const { id: conversationId, messages } = await resumeConversation(
    user.id,
    user.role,
    defaultContextClassFor(user.role)
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-mv-plum flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-mv-rose" />
            ChatRestore
          </h1>
          <p className="text-slate-500 mt-1">
            Hello {user.firstName} — scripture-anchored guidance, any hour of the day.
          </p>
        </div>
        <Link
          href="/chatrestore/plan"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-mv-plum hover:text-mv-rose transition"
        >
          View your 7-day plan
          <ArrowUpRight className="w-4 h-4" />
        </Link>
      </div>

      <ChatInterface conversationId={conversationId} initialMessages={messages} />
    </div>
  )
}

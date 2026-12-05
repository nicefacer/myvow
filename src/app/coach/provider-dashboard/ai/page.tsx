import { Sparkles } from 'lucide-react'
import { requireUser } from '@/lib/session'
import { ChatInterface } from '@/components/chatrestore/ChatInterface'
import { resumeConversation } from '@/lib/conversation-resume'
import { defaultContextClassFor } from '@/lib/ai-chat-crypto'

export const metadata = { title: 'ChatRestore | MyVow' }

export const dynamic = 'force-dynamic'

/**
 * ChatRestore for coaches. There is deliberately NO paywall here.
 *
 * ChatRestore is included in the coach membership (owner-confirmed
 * 2026-10-10): an approved coach is floored at MIRACLE by ROLE_PLAN_FLOOR in
 * src/lib/plans.ts, so every coach reaching this page already clears any gate
 * that could be written. The only accounts a gate could still fire for are the
 * STAFF/ADMIN/SUPER_ADMIN roles the middleware also admits to this portal --
 * and showing them a subscription upsell inside an admin audit view is worse
 * than simply letting the chat work at their own plan's volume.
 */
export default async function CoachAIPage() {
  const user = await requireUser('/auth/o/login')

  // A thread id is what makes turns persist: without one the chat route
  // writes nothing, so there is never anything to come back to. A coach's
  // default class is the provider workbench, so this never resumes a personal
  // thread into their professional screen.
  const resumed = await resumeConversation(
    user.id,
    user.role,
    defaultContextClassFor(user.role)
  )

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
          <Sparkles className="w-6 h-6 text-mv-rose-ink" />
          ChatRestore
        </h1>
        <p className="text-slate-500 mt-1">
          Draft materials, analyse notes, and prepare exercises for the couples you serve.
        </p>
        <p className="text-sm text-slate-500 mt-1">
          Included with your coach membership &mdash; unlimited messaging, no separate subscription.
        </p>
      </div>

      {/* Keyed on the thread, so the refresh after a code unlock remounts
          the chat with the history the closed state withheld. */}
      <ChatInterface
        key={resumed.id ?? 'closed'}
        conversationId={resumed.id ?? undefined}
        initialMessages={resumed.messages}
        locked={resumed.closed}
        contextClass={defaultContextClassFor(user.role)}
      />
    </div>
  )
}

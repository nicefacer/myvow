import Link from 'next/link'
import { Sparkles, Lock, Check } from 'lucide-react'
import { withRls } from '@/lib/rls'
import { requireUser } from '@/lib/session'
import { ChatInterface } from '@/components/chatrestore/ChatInterface'
import { resumeConversation } from '@/lib/conversation-resume'
import { defaultContextClassFor } from '@/lib/ai-chat-crypto'
import { PAID_TIERS } from '@/lib/pricing'
import { mainSiteHref } from '@/lib/site-urls'
import { PLAN_MESSAGE_CAP, ROLLING_WINDOW_HOURS } from '@/lib/chatrestore/caps'

export const metadata = { title: 'ChatRestore | MyVow' }

export const dynamic = 'force-dynamic'

// Paid tiers come from the shared pricing source.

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

  // covenant_subscriptions is a Phase-1 RLS table (Slice 7); this is the
  // coach's own AI subscription.
  const subscription = await withRls(user.id, 'COACH', (tx) =>
    tx.covenantSubscription.findUnique({
      where: { userId: user.id },
      select: { tier: true, status: true },
    })
  )

  const unlocked =
    subscription != null &&
    subscription.status === 'ACTIVE' &&
    PAID_TIERS.includes(subscription.tier as any)

  if (!unlocked) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[calc(100vh-12rem)] bg-white rounded-3xl border border-slate-200 shadow-sm p-8 text-center relative overflow-hidden">
        <div className="absolute top-0 left-0 w-full h-64 bg-gradient-to-b from-plum-50/80 to-transparent" />

        <div className="relative z-10 max-w-xl mx-auto space-y-8">
          <div className="w-20 h-20 bg-plum-100 text-plum-800 rounded-2xl flex items-center justify-center mx-auto shadow-sm rotate-3">
            <Lock className="w-9 h-9" />
          </div>

          <div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 mb-3">
              Unlock ChatRestore
            </h1>
            <p className="text-slate-500 leading-relaxed">
              Draft coaching materials, analyse session notes and prepare exercises with the same
              scripture-anchored model your clients use.
            </p>
            <p className="text-sm text-slate-400 mt-3">
              Your plan: <strong>{subscription?.tier ?? 'FREE'}</strong>
              {subscription && subscription.status !== 'ACTIVE'
                ? ` (${subscription.status})`
                : ''}
            </p>
          </div>

          <ul className="text-left space-y-3 max-w-sm mx-auto">
            {[
              // Either paid plan unlocks this page, and only Miracle Mirror is
              // unlimited, so the line names both allowances.
              `${PLAN_MESSAGE_CAP.STANDER} messages every ${ROLLING_WINDOW_HOURS} hours on Covenant Stander, unlimited on Miracle Mirror`,
              'Deep Scripture Vault retrieval',
              // This list is what a counsellor is PAYING for, so an
              // unbuilt feature may not sit in it unmarked.
              'Session summaries (planned, not yet available)',
              'Priority safety review',
            ].map((feature) => (
              <li key={feature} className="flex items-start gap-2 text-sm text-slate-700">
                <Check className="w-4 h-4 text-mv-leaf shrink-0 mt-0.5" />
                {feature}
              </li>
            ))}
          </ul>

          <Link
            href={mainSiteHref('/chatrestore#pricing')}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-mv-plum hover:bg-mv-plum-soft text-white px-6 py-3.5 font-semibold transition-colors min-h-[48px]"
          >
            <Sparkles className="w-4 h-4" />
            View plans
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
          <Sparkles className="w-6 h-6 text-mv-rose" />
          ChatRestore
        </h1>
        <p className="text-slate-500 mt-1">
          Draft materials, analyse notes, and prepare exercises for the couples you serve.
        </p>
      </div>

      {/* Keyed on the thread, so the refresh after a passkey unlock remounts
          the chat with the history the closed state withheld. */}
      <ChatInterface
        key={resumed.id ?? 'closed'}
        conversationId={resumed.id ?? undefined}
        initialMessages={resumed.messages}
        locked={resumed.closed}
      />
    </div>
  )
}

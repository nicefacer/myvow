'use client'

import { useState } from 'react'
import { Check, Loader2, Lock, Sparkles } from 'lucide-react'
import { MYVOW_AI_TIERS } from '@/lib/pricing'
import { PLAN_RANK, type Plan } from '@/lib/plans'

/**
 * ChatRestore's plans, bought from inside the workspace.
 *
 * The main site's equivalent is src/components/plans/UpgradePanel.tsx, mounted
 * on the role dashboards. That one is light themed and lists the membership's
 * features -- The Village, Learning Path, retreats, prayer circles -- which is
 * the right description of MyVow and the wrong one here: somebody on this page
 * is buying the model. These cards come from MYVOW_AI_TIERS, which is
 * ChatRestore's own tier table in src/lib/pricing.ts.
 *
 * The checkout POST is the existing shared one. A second route that mints
 * Stripe sessions is how one of them ends up granting a tier without a signed
 * webhook; the tier is granted solely by checkout.session.completed either
 * way. What this branch changed is where that route sends the member BACK --
 * it was hardcoded to the main site, so paying for ChatRestore returned you to
 * a different product.
 *
 * Plain ASCII only, like the rest of this repository.
 */

export function ChatRestoreUpgrade({
  currentPlan,
  /** True when Stripe is already billing this member. */
  hasActiveSubscription,
}: {
  currentPlan: Plan
  hasActiveSubscription: boolean
}) {
  const [loading, setLoading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function choose(tier: string) {
    if (tier === 'FREE' || tier === currentPlan) return
    setError(null)
    setLoading(tier)
    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'We could not start checkout just now.')
        setLoading(null)
        return
      }
      // A real navigation to Stripe's hosted page, not a client route.
      window.location.href = data.url
    } catch {
      setError('We could not reach the server. Please try again.')
      setLoading(null)
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <p className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}

      {/* The route refuses a second checkout while one subscription is live,
          with a 409. Saying so up front is better than letting someone pick a
          card and read the refusal afterwards. */}
      {hasActiveSubscription && (
        <p className="rounded-xl border border-amber-500/20 bg-amber-500/[0.07] px-4 py-3 text-sm leading-relaxed text-amber-100/80">
          You have a plan running. To move to a different one, cancel the current plan in Settings
          first -- you keep it until the period you have paid for ends.
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {MYVOW_AI_TIERS.map((tier) => {
          const isCurrent = tier.id === currentPlan
          const isFree = tier.id === 'FREE'
          // Below the current plan: not an upgrade, and the checkout route
          // would refuse it anyway. Shown, because the member should be able to
          // see what they already have above them, but not offered.
          const isLower = PLAN_RANK[tier.id as Plan] < PLAN_RANK[currentPlan]
          const blocked = isCurrent || isFree || isLower || hasActiveSubscription

          return (
            <div
              key={tier.id}
              className={`flex flex-col rounded-2xl border p-5 ${
                isCurrent
                  ? 'border-mv-rose/50 bg-mv-rose/[0.06]'
                  : tier.highlight
                    ? 'border-white/20 bg-[#1f1f1f]'
                    : 'border-white/10 bg-[#1f1f1f]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-white">
                  {tier.highlight && <Sparkles className="h-3.5 w-3.5 text-mv-rose" />}
                  {tier.name}
                </h2>
                {isCurrent ? (
                  <span className="shrink-0 rounded-full bg-mv-rose/20 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-mv-rose-ink">
                    Current
                  </span>
                ) : tier.tag ? (
                  <span className="shrink-0 rounded-full border border-white/15 px-2 py-0.5 text-[10px] uppercase tracking-wide text-[#8f8f8f]">
                    {tier.tag}
                  </span>
                ) : null}
              </div>

              <p className="mt-3">
                <span className="text-2xl font-semibold text-white">{tier.price}</span>
                <span className="text-sm text-[#8f8f8f]">{tier.cadence}</span>
              </p>

              <ul className="mt-4 flex-1 space-y-2">
                {tier.features.map((f) => (
                  <li key={f} className="flex gap-2 text-sm leading-relaxed text-[#b4b4b4]">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>

              <button
                onClick={() => choose(tier.id)}
                disabled={blocked || loading !== null}
                title={
                  isCurrent
                    ? 'This is your plan.'
                    : isFree
                      ? 'Free is where everyone starts; there is nothing to buy.'
                      : isLower
                        ? 'Lower than your current plan. Cancel first to move down.'
                        : hasActiveSubscription
                          ? 'Cancel your current plan first.'
                          : undefined
                }
                className={`mt-5 w-full rounded-lg px-3 py-2.5 text-sm font-medium ${
                  blocked
                    ? 'cursor-not-allowed bg-white/10 text-[#8f8f8f]'
                    : 'bg-white text-[#171717] hover:bg-white/90'
                }`}
              >
                {loading === tier.id ? (
                  <Loader2 className="mr-1.5 inline h-4 w-4 animate-spin" />
                ) : blocked && !isCurrent && !isFree ? (
                  <Lock className="mr-1.5 inline h-3.5 w-3.5" />
                ) : null}
                {isCurrent
                  ? 'Your plan'
                  : isFree
                    ? 'Where everyone starts'
                    : isLower
                      ? 'Lower than yours'
                      : `Choose ${tier.name}`}
              </button>
            </div>
          )
        })}
      </div>

      <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.02] p-5">
        <p className="text-sm leading-relaxed text-[#b4b4b4]">
          Payment is taken by Stripe; ChatRestore never sees your card. You can cancel any time
          from Settings and you keep the plan until the period you have paid for ends.
        </p>
        <p className="text-sm leading-relaxed text-[#8f8f8f]">
          Crisis escalation is on every plan, including Free. It is never behind a paywall.
        </p>
      </div>
    </div>
  )
}

'use client'

import { useState } from 'react'
import { Check, Loader2, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { PLAN_LABEL, type Plan } from '@/lib/plans'
import { FeatureLock } from '@/components/plans/FeatureLock'
import { PLAN_PRICE_MONTHLY } from '@/lib/pricing'
import { chatAllowanceLabel } from '@/lib/chatrestore/caps'

// The shared display price; see src/lib/pricing.ts.
const PLAN_PRICE: Record<Plan, string> = PLAN_PRICE_MONTHLY

const PLAN_FEATURES: Record<Plan, string[]> = {
  FREE: [
    'Community / The Village',
    'Daily check-ins & mood tracker',
    chatAllowanceLabel('FREE'),
    'Support: ticket + email + AI agent',
    'Shop, Blog, Events, Friends, Community Groups',
    'Testimonials — post & read',
  ],
  STANDER: [
    'Everything in Free',
    chatAllowanceLabel('STANDER'),
    'Learning Path + gamified quizzes & homework',
    'Support: live chat + faster responses',
  ],
  MIRACLE: [
    'Everything in Covenant Stander',
    chatAllowanceLabel('MIRACLE'),
    'Custom AI prayer & fasting plans',
    'Couples-linked account progress',
    'Retreats access',
    'Prayer Circles (vetted, led)',
    'Support: priority live chat',
  ],
}

/**
 * Shared Upgrade panel, mounted on every role dashboard's /upgrade page.
 * Shows the three plans against the owner-confirmed matrix, highlights the
 * caller's current plan, and starts a real Stripe checkout via the existing
 * POST /api/stripe/checkout route. FREE is the downgrade/no-op: there is
 * nothing to check out.
 */
export function UpgradePanel({ currentPlan }: { currentPlan: Plan }) {
  const [loadingTier, setLoadingTier] = useState<Plan | null>(null)
  const [error, setError] = useState('')

  async function choose(tier: Plan) {
    if (tier === 'FREE' || tier === currentPlan) return
    setError('')
    setLoadingTier(tier)
    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'Could not start checkout.')
        setLoadingTier(null)
        return
      }
      window.location.href = data.url
    } catch {
      setError('Something went wrong. Please try again.')
      setLoadingTier(null)
    }
  }

  return (
    <div className="space-y-8 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Upgrade</h1>
        <p className="text-slate-500 mt-1">
          Choose the plan that fits where you are. You can change or cancel any time.
        </p>
      </div>

      {error && (
        <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {(['FREE', 'STANDER', 'MIRACLE'] as Plan[]).map((plan) => {
          const isCurrent = plan === currentPlan
          return (
            <Card
              key={plan}
              className={cn(
                'flex flex-col',
                plan === 'MIRACLE' && 'border-rose-300 shadow-md',
                isCurrent && 'ring-2 ring-plum-500'
              )}
            >
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="flex items-center gap-1.5">
                    {plan === 'MIRACLE' && <Sparkles className="w-4 h-4 text-rose-500" />}
                    {PLAN_LABEL[plan]}
                  </CardTitle>
                  {isCurrent && (
                    <span className="text-xs font-semibold text-plum-600 bg-plum-100 px-2 py-1 rounded-full">
                      Current plan
                    </span>
                  )}
                </div>
                <CardDescription className="text-2xl font-bold text-slate-900">
                  {PLAN_PRICE[plan]}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex-1 flex flex-col gap-4">
                <ul className="space-y-2 flex-1">
                  {PLAN_FEATURES[plan].map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm text-slate-700">
                      <Check className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                      {f}
                    </li>
                  ))}
                </ul>
                <Button
                  className={cn(
                    'w-full',
                    plan === 'MIRACLE' && 'bg-rose-600 hover:bg-rose-700 text-white'
                  )}
                  variant={plan === 'FREE' || isCurrent ? 'outline' : 'default'}
                  disabled={plan === 'FREE' || isCurrent || loadingTier !== null}
                  onClick={() => choose(plan)}
                >
                  {loadingTier === plan ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isCurrent ? (
                    'Your plan'
                  ) : plan === 'FREE' ? (
                    'Free forever'
                  ) : (
                    `Choose ${PLAN_LABEL[plan]}`
                  )}
                </Button>
              </CardContent>
            </Card>
          )
        })}
      </div>

      <div>
        <h2 className="text-lg font-semibold text-slate-900 mb-3">A Miracle Mirror feature</h2>
        <FeatureLock
          plan={currentPlan}
          feature="prayer_circles"
          reason="Prayer Circles are vetted, led groups available on Miracle Mirror."
        >
          <Card>
            <CardContent className="p-6">
              <p className="font-medium text-slate-900">Prayer Circles</p>
              <p className="text-sm text-slate-600 mt-1">
                Join a small, led group of women praying through restoration together — vetted,
                confidential, and facilitated weekly.
              </p>
            </CardContent>
          </Card>
        </FeatureLock>
      </div>
    </div>
  )
}

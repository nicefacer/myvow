'use client'

import Link from 'next/link'
import { Lock, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { PLAN_LABEL, FEATURE_MIN_PLAN, type Plan, type Feature, canAccess } from '@/lib/plans'

/** A small pill for headers, e.g. "Miracle Mirror" or "Free". */
export function PlanBadge({ plan, className }: { plan: Plan; className?: string }) {
  const variant: React.ComponentProps<typeof Badge>['variant'] =
    plan === 'MIRACLE' ? 'warning' : plan === 'STANDER' ? 'secondary' : 'outline'
  return (
    <Badge variant={variant} className={cn('gap-1', className)}>
      {plan === 'MIRACLE' && <Sparkles className="w-3 h-3" />}
      {PLAN_LABEL[plan]}
    </Badge>
  )
}

interface FeatureLockProps {
  children: React.ReactNode
  /** Precomputed by the caller (e.g. from a server component using canAccess). */
  allowed?: boolean
  /** Alternative to `allowed`: pass the user's plan and the feature directly. */
  plan?: Plan
  feature?: Feature
  /** Short reason shown on the locked panel, e.g. "Prayer Circles are a Miracle Mirror feature." */
  reason?: string
  /** Where the "Upgrade" button links. Defaults to the client Upgrade page. */
  upgradeHref?: string
  className?: string
}

/**
 * Renders `children` when the feature is allowed. Otherwise renders a
 * blurred, disabled preview of the same children behind a short reason and an
 * "Upgrade" button.
 *
 * Either pass `allowed` directly (server components can compute it once with
 * `canAccess`), or pass `plan` + `feature` and let this component compute it.
 */
export function FeatureLock({
  children,
  allowed,
  plan,
  feature,
  reason,
  upgradeHref = '/client/dashboard/upgrade',
  className,
}: FeatureLockProps) {
  const isAllowed = allowed ?? (plan && feature ? canAccess(plan, feature) : false)

  if (isAllowed) return <>{children}</>

  const requiredLabel = feature ? PLAN_LABEL[FEATURE_MIN_PLAN[feature]] : undefined
  const message =
    reason ?? (requiredLabel ? `This is a ${requiredLabel} feature.` : 'Upgrade your plan to unlock this.')

  return (
    <div className={cn('relative overflow-hidden rounded-2xl', className)}>
      <div aria-hidden className="pointer-events-none select-none blur-sm opacity-50">
        {children}
      </div>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white/70 backdrop-blur-[1px] text-center px-6">
        <span className="w-10 h-10 rounded-full bg-plum-100 flex items-center justify-center">
          <Lock className="w-5 h-5 text-plum-600" />
        </span>
        <p className="text-sm font-medium text-slate-700 max-w-xs">{message}</p>
        <Button asChild size="sm" className="bg-rose-600 hover:bg-rose-700 text-white">
          <Link href={upgradeHref}>Upgrade</Link>
        </Button>
      </div>
    </div>
  )
}

/**
 * ChatRestore's per-plan message allowance, as plain data with no database
 * access, so pricing cards and client components can describe the limits
 * from the same numbers the chat route enforces (src/lib/chatrestore/volume.ts
 * re-exports these and does the counting).
 *
 * Owner-confirmed 2026-09-24 production values (docs/superpowers/specs/
 * 2026-09-24-slice-3-chatrestore-restoration.md): FREE 12 and STANDER 80
 * messages in any rolling 3 hours; MIRACLE has no user-facing cap, only a
 * fair-use guard against scripted abuse. Do not change them without another
 * owner sign-off. Safety messages (SOS, crisis, "get me a human") never count
 * and are never blocked, on any plan.
 */
import type { Plan } from '@/lib/plans'

export const ROLLING_WINDOW_HOURS = 3
export const ROLLING_WINDOW_MS = ROLLING_WINDOW_HOURS * 60 * 60 * 1000

/** null means "no user-facing cap" (MIRACLE). */
export const PLAN_MESSAGE_CAP: Record<Plan, number | null> = {
  FREE: 12,
  STANDER: 80,
  MIRACLE: null,
}

/**
 * The plan's chat allowance in words, for plan cards and upgrade prompts.
 * Derived from PLAN_MESSAGE_CAP so the copy cannot promise more than the
 * chat route allows.
 */
export function chatAllowanceLabel(plan: Plan): string {
  const cap = PLAN_MESSAGE_CAP[plan]
  if (cap === null) return 'Unlimited ChatRestore messaging (fair use)'
  return `${cap} ChatRestore messages every ${ROLLING_WINDOW_HOURS} hours`
}

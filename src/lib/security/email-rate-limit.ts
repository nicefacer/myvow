/**
 * The rate limit every route that sends email goes through.
 *
 * A route that sends mail on a caller's behalf is a way to make our domain
 * send mail: to staff (a support ticket, a testimonial, a contact form), or
 * to another member (a decision on their application). Unlimited, one script
 * can fill the admins' inboxes, burn the sending quota, and get the domain's
 * reputation marked down by the mailbox providers -- after which the password
 * resets and crisis notices stop arriving too. So every such route is
 * limited, keyed on the caller (or the IP, for a public form).
 *
 * Built on the same in-memory limiter as the rest of the app
 * (src/lib/rate-limit.ts): per process, reset on restart. It stops bursts,
 * which is the abuse that matters here; the durable per-address limits in the
 * main contact form remain the model for anything that needs more.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { rateLimit } from '@/lib/rate-limit'

export interface EmailLimit {
  limit: number
  windowMs: number
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** The limits, in one place so a reviewer can see them together. */
export const EMAIL_LIMITS = {
  /** Anonymous public forms, per IP. */
  publicForm: { limit: 5, windowMs: 10 * MINUTE },
  /** Anonymous public forms, per address typed into the form. */
  publicFormPerAddress: { limit: 3, windowMs: HOUR },
  /** A signed-in member writing to staff: tickets, testimonials, applications. */
  memberToStaff: { limit: 10, windowMs: HOUR },
  /** Purchases that send a receipt-style notice. */
  memberPurchase: { limit: 20, windowMs: HOUR },
  /** Staff decisions that notify the person decided about. */
  staffDecision: { limit: 60, windowMs: MINUTE },
} as const satisfies Record<string, EmailLimit>

/**
 * Null when the caller may proceed; otherwise the 429 to return.
 *
 * `bucket` names the route, `who` is the user id, IP or address. Keys are
 * namespaced so one route's traffic never spends another's allowance.
 */
export function emailRateLimit(bucket: string, who: string, limit: EmailLimit): NextResponse | null {
  const { success } = rateLimit({ key: `email:${bucket}:${who}`, limit: limit.limit, windowMs: limit.windowMs })
  if (success) return null
  return NextResponse.json(
    { error: 'Too many requests. Please wait a little and try again.' },
    { status: 429, headers: { 'Retry-After': String(Math.ceil(limit.windowMs / 1000)) } }
  )
}

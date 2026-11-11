import { NextResponse } from 'next/server'
import { z } from 'zod'
import { rateLimitIp } from '@/lib/security/client-ip'
import { rateLimit } from '@/lib/rate-limit'
import { confirmNewsletterSubscription } from '@/lib/newsletter'

/**
 * POST /api/newsletter/confirm -- the second half of double opt-in.
 *
 * A POST from a button on /newsletter/confirm, deliberately not a GET on the
 * emailed link itself: corporate mail scanners and link previewers fetch every
 * URL in a message, and a GET that subscribed on fetch would confirm addresses
 * nobody clicked -- defeating the whole point of the second step.
 *
 * Rate-limited per IP because each token guess is a database lookup; tokens
 * are 32 random bytes, so the limit is about load, not guessing.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
const bodySchema = z.object({ token: z.string().regex(/^[0-9a-f]{64}$/) })

export async function POST(req: Request) {
  const limited = rateLimit({ key: `newsletter-confirm:${rateLimitIp(req.headers)}`, limit: 20, windowMs: 10 * 60_000 })
  if (!limited.success) {
    return NextResponse.json({ ok: false, error: 'Too many requests. Please wait a little.' }, { status: 429 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: 'This confirmation link is not valid.' }, { status: 400 })
  }

  try {
    const outcome = await confirmNewsletterSubscription(parsed.data.token)
    if (outcome === 'confirmed') return NextResponse.json({ ok: true })
    if (outcome === 'unavailable') {
      return NextResponse.json({ ok: false, error: 'Subscriptions are not open yet.' }, { status: 503 })
    }
    return NextResponse.json(
      { ok: false, error: 'This link has expired or was already used. Subscribe again from the footer.' },
      { status: 410 }
    )
  } catch (err) {
    console.error('[newsletter] confirmation failed', err)
    return NextResponse.json(
      { ok: false, error: 'We could not complete your subscription just now. Please try the link again.' },
      { status: 502 }
    )
  }
}

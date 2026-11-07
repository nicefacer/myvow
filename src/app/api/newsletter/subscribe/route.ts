import { NextResponse } from 'next/server'
import { z } from 'zod'
import { rateLimitIp } from '@/lib/security/client-ip'
import { EMAIL_LIMITS, emailRateLimit } from '@/lib/security/email-rate-limit'
import { normaliseEmail, requestNewsletterSubscription } from '@/lib/newsletter'

/**
 * POST /api/newsletter/subscribe -- the footer's "Stay Connected" form.
 *
 * Public, so it is rate-limited per IP and per address before anything is
 * sent, and it carries a honeypot field (`website`) that people never see and
 * bots fill in. The answer is the same whether or not the address is already
 * subscribed, so the form cannot be used to learn who is on the list.
 *
 * Nothing is added to any list here: this sends the double opt-in email. See
 * src/lib/newsletter.ts.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
const bodySchema = z.object({
  email: z.string().trim().email().max(254),
  website: z.string().max(200).optional(),
})

const SENT = { ok: true, message: 'Check your inbox for a link to confirm your subscription.' }

export async function POST(req: Request) {
  const byIp = emailRateLimit('newsletter-subscribe', rateLimitIp(req.headers), EMAIL_LIMITS.publicForm)
  if (byIp) return byIp

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: 'Please enter a valid email address.' }, { status: 400 })
  }

  // A bot filled the hidden field. Answer exactly as for a person, send nothing.
  if (parsed.data.website) return NextResponse.json(SENT)

  const email = normaliseEmail(parsed.data.email)
  const byAddress = emailRateLimit('newsletter-subscribe-address', email, EMAIL_LIMITS.publicFormPerAddress)
  if (byAddress) return byAddress

  try {
    const outcome = await requestNewsletterSubscription(email)
    if (outcome === 'unavailable') {
      return NextResponse.json(
        { ok: false, error: 'Subscriptions are not open yet. Please try again soon.' },
        { status: 503 }
      )
    }
    return NextResponse.json(SENT)
  } catch (err) {
    console.error('[newsletter] could not send the confirmation email', err)
    return NextResponse.json(
      { ok: false, error: 'We could not send the confirmation email just now. Please try again.' },
      { status: 502 }
    )
  }
}

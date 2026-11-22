import { NextRequest, NextResponse } from 'next/server'
import { rateLimit } from '@/lib/rate-limit'
import { clientIpFrom } from '@/lib/client-headers'
import { verifyCapToken } from '@/lib/cap'
import { fileHelpTicket, helpTicketSchema } from '@/lib/chatwoot/tickets'

/**
 * POST /api/help/ticket -- the Help Center ticket form for visitors who are
 * not signed in. Files the ticket into Chatwoot's API inbox
 * (src/lib/chatwoot/tickets.ts); replies go out by email.
 *
 * Guarded like the other public forms: a per-IP rate limit, a honeypot field,
 * and the Cap proof-of-work captcha used by registration.
 */
const IP_LIMIT = 5
const IP_WINDOW_MS = 10 * 60 * 1000

export async function POST(request: NextRequest) {
  const ip = clientIpFrom(request.headers) ?? 'unknown'
  if (!rateLimit({ key: `help-ticket:${ip}`, limit: IP_LIMIT, windowMs: IP_WINDOW_MS }).success) {
    return NextResponse.json(
      { ok: false, error: 'Too many tickets have been sent. Please wait a while before trying again.' },
      { status: 429 }
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'The request could not be read.' }, { status: 400 })
  }

  const parsed = helpTicketSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Please check the highlighted fields.',
        fields: Object.keys(parsed.error.flatten().fieldErrors),
      },
      { status: 400 }
    )
  }

  const captcha = await verifyCapToken(parsed.data.captchaToken)
  if (!captcha.success) {
    return NextResponse.json(
      { ok: false, error: captcha.error ?? 'Please complete the captcha.' },
      { status: 400 }
    )
  }

  const result = await fileHelpTicket(parsed.data)
  if (result.ok) {
    return NextResponse.json({ ok: true, reference: result.conversationId }, { status: 201 })
  }
  if (result.reason === 'unconfigured') {
    return NextResponse.json(
      { ok: false, error: 'Tickets are not switched on yet. Please email us instead.' },
      { status: 503 }
    )
  }
  return NextResponse.json(
    {
      ok: false,
      error: 'Your ticket was not sent because of a problem on our side. Please try again, or email us.',
    },
    { status: 502 }
  )
}

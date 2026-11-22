import { NextRequest, NextResponse } from 'next/server'
import { sendEmail } from '@/lib/email'
import { supportEmail } from '@/lib/chatwoot/config'
import { ticketReplyEmail, ticketReplyFrom, webhookTokenMatches } from '@/lib/chatwoot/webhook'

/**
 * POST /api/help/chatwoot-webhook?token=...
 *
 * The webhook URL of the "Help Center Tickets" API inbox in Chatwoot. When an
 * agent replies to a ticket, Chatwoot posts the message here and it is emailed
 * to the visitor who filed it (src/lib/chatwoot/webhook.ts). Every other event
 * is acknowledged and ignored.
 */
export async function POST(request: NextRequest) {
  if (!webhookTokenMatches(request.nextUrl.searchParams.get('token'))) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  let payload: unknown
  try {
    payload = await request.json()
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 })
  }

  const reply = ticketReplyFrom(payload)
  if (!reply) return NextResponse.json({ ok: true, delivered: false })

  const from = supportEmail()
  const mail = ticketReplyEmail(reply, from)
  try {
    await sendEmail({
      to: reply.to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      replyTo: from,
      category: 'Support reply',
    })
  } catch (err) {
    // Name only: the message can echo the recipient.
    console.error('[chatwoot-webhook] reply email failed', {
      name: err instanceof Error ? err.name : typeof err,
      conversationId: reply.conversationId,
    })
    // Reported as a failure rather than swallowed, so it shows as failed upstream.
    return NextResponse.json({ ok: false }, { status: 502 })
  }

  return NextResponse.json({ ok: true, delivered: true })
}

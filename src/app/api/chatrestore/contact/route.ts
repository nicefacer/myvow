import { NextRequest, NextResponse } from 'next/server'
import { mailDeliveryConfigured, sendEmail } from '@/lib/email'
import { z } from 'zod'
import { rateLimitIp } from '@/lib/security/client-ip'
import { EMAIL_LIMITS, emailRateLimit } from '@/lib/security/email-rate-limit'

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const schema = z.object({
  name: z.string().min(1).max(120),
  email: z.string().email(),
  organization: z.string().max(160).optional(),
  role: z.string().max(160).optional(),
  amount: z.string().max(80).optional(),
  message: z.string().min(1).max(4000),
})

export async function POST(req: NextRequest) {
  // Public and unauthenticated, and every accepted submission sends an email,
  // so it is limited per IP before anything else runs and per address once
  // the form is parsed. It had neither.
  const byIp = emailRateLimit('chatrestore-contact', rateLimitIp(req.headers), EMAIL_LIMITS.publicForm)
  if (byIp) return byIp

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON' }, { status: 400 })
  }

  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: 'Invalid input', issues: parsed.error.flatten() }, { status: 400 })
  }

  const { name, email, organization, role, amount, message } = parsed.data

  const byAddress = emailRateLimit(
    'chatrestore-contact-address',
    email.trim().toLowerCase(),
    EMAIL_LIMITS.publicFormPerAddress
  )
  if (byAddress) return byAddress
  // Destination is environment-configured; no address is baked into the source.
  const to = process.env.MYVOW_CONTACT_TO
  if (!to) {
    console.error('[myvow contact] MYVOW_CONTACT_TO is not configured — inquiry not delivered')
    return NextResponse.json(
      { ok: false, error: 'Contact routing is not configured. Please try again later.' },
      { status: 503 }
    )
  }
  const emailText = [
    `New ChatRestore supporter inquiry`,
    ``,
    `Name: ${name}`,
    `Email: ${email}`,
    organization ? `Organization: ${organization}` : null,
    role ? `Role: ${role}` : null,
    amount ? `Interested support level: ${amount}` : null,
    ``,
    `Message:`,
    message,
  ].filter(Boolean).join('\n')

  // Through the one sender every other MyVow mail uses (Mailtrap when it is
  // configured, SMTP otherwise), rather than a transport of its own built
  // from the SMTP settings on every request.
  if (!mailDeliveryConfigured()) {
    console.log(`[ChatRestore contact] mail not configured -- logging only:\n${emailText}`)
    return NextResponse.json({
      ok: true,
      delivered: false,
      note: 'Message received (mail not configured -- logged server-side).',
    })
  }

  try {
    await sendEmail({
      to,
      replyTo: email,
      subject: `[ChatRestore] Supporter inquiry from ${name}`,
      text: emailText,
      html: `<pre style="font-family:system-ui,sans-serif;white-space:pre-wrap">${escapeHtml(emailText)}</pre>`,
      category: 'Contact form',
    })
    return NextResponse.json({ ok: true, delivered: true })
  } catch (err) {
    console.error('[ChatRestore contact] mail error', err)
    return NextResponse.json({ ok: false, error: 'Mail delivery failed' }, { status: 502 })
  }
}

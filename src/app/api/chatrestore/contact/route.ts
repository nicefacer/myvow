import { NextRequest, NextResponse } from 'next/server'
import nodemailer from 'nodemailer'
import { z } from 'zod'
import { rateLimitIp } from '@/lib/security/client-ip'
import { EMAIL_LIMITS, emailRateLimit } from '@/lib/security/email-rate-limit'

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
  const host = process.env.SMTP_HOST
  const port = process.env.SMTP_PORT ? Number(process.env.SMTP_PORT) : undefined
  const user = process.env.SMTP_USER
  const pass = process.env.SMTP_PASS
  const from = process.env.SMTP_FROM || process.env.EMAIL_FROM || user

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

  if (!host || !user || !pass) {
    console.log('[ChatRestore contact] SMTP not configured — logging only:\n' + emailText)
    return NextResponse.json({
      ok: true,
      delivered: false,
      note: 'Message received (SMTP not configured — logged server-side).',
    })
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port: port || 587,
      secure: (port || 587) === 465,
      auth: { user, pass },
    })
    await transporter.sendMail({
      from,
      to,
      replyTo: email,
      subject: `[ChatRestore] Supporter inquiry from ${name}`,
      text: emailText,
    })
    return NextResponse.json({ ok: true, delivered: true })
  } catch (err) {
    console.error('[ChatRestore contact] mail error', err)
    return NextResponse.json({ ok: false, error: 'Mail delivery failed' }, { status: 502 })
  }
}

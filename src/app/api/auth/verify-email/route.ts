import { NextRequest, NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { prisma } from '@/lib/prisma'
import { getIdentity } from '@/lib/identity'
import { rateLimit } from '@/lib/rate-limit'
import { consumeToken, createToken } from '@/lib/tokens'
import { brandForRequest, sendAccountVerificationEmail } from '@/lib/auth-brand'
import { logAudit } from '@/lib/audit'

/**
 * POST — confirm an email address using the token from the verification email.
 */
export async function POST(request: NextRequest) {
  const ip = rateLimitIp(request.headers)
  const { success } = rateLimit({ key: `verify-email:${ip}`, limit: 10, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  const { token } = await request.json().catch(() => ({ token: null }))

  const email = await consumeToken('verify-email', token)
  if (!email) {
    return NextResponse.json(
      { error: 'This verification link is invalid or has expired. Request a new one below.' },
      { status: 400 }
    )
  }

  const user = await prisma.user.findUnique({ where: { email } })
  if (!user) {
    return NextResponse.json({ error: 'Account not found' }, { status: 404 })
  }

  if (!user.emailVerified) {
    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: new Date() },
    })
    await logAudit({
      userId: user.id,
      userEmail: email,
      action: 'UPDATE',
      entity: 'User',
      entityId: user.id,
      ipAddress: ip,
    })
  }

  return NextResponse.json({ verified: true, email })
}

/**
 * PUT — resend a verification email. Always responds the same way so the
 * endpoint cannot be used to probe which addresses have accounts.
 */
export async function PUT(request: NextRequest) {
  const ip = rateLimitIp(request.headers)
  const { success } = rateLimit({ key: `verify-resend:${ip}`, limit: 3, windowMs: 300_000 })

  const generic = NextResponse.json({
    message: 'If that address needs verifying, a new link is on its way.',
  })
  if (!success) return generic

  const { email } = await request.json().catch(() => ({ email: null }))
  if (!email) return generic

  const user = await prisma.user.findUnique({ where: { email } })
  if (user && !user.emailVerified) {
    const token = await createToken('verify-email', user.email)
    try {
      // Greeting name from the sealed identity record, not off User.
      const identity = await getIdentity(user.id)
      // Branded by the host the resend was asked for on, so someone who hit
      // "resend" on ChatRestore's confirmation screen gets ChatRestore's mail
      // and a link back to ChatRestore -- not the main site's.
      await sendAccountVerificationEmail({
        brand: brandForRequest(request),
        to: user.email,
        name: identity?.firstName ?? '',
        token,
      })
    } catch (err) {
      console.error('[verify-email] resend failed', err)
    }
  }

  return generic
}

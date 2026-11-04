import { NextRequest, NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { consumeToken } from '@/lib/tokens'
import { logAudit } from '@/lib/audit'
import { revokeTrustedDevices } from '@/lib/trusted-device'

/**
 * Completes the password reset started by /api/auth/forgot-password.
 * The token is single-use and expires after an hour (see lib/tokens).
 */
export async function POST(request: NextRequest) {
  const ip = rateLimitIp(request.headers)
  const { success } = rateLimit({ key: `reset-password:${ip}`, limit: 5, windowMs: 300_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many attempts. Please try again shortly.' }, { status: 429 })
  }

  const { token, password } = await request.json().catch(() => ({ token: null, password: null }))

  if (!token || !password) {
    return NextResponse.json({ error: 'Reset token and new password are required.' }, { status: 400 })
  }

  if (typeof password !== 'string' || password.length < 8) {
    return NextResponse.json({ error: 'Password must be at least 8 characters.' }, { status: 400 })
  }

  const email = await consumeToken('reset-password', token)
  if (!email) {
    return NextResponse.json(
      { error: 'This reset link is invalid or has expired. Please request a new one.' },
      { status: 400 }
    )
  }

  const user = await prisma.user.findUnique({ where: { email } })
  if (!user) {
    return NextResponse.json({ error: 'Account not found.' }, { status: 404 })
  }

  const hashed = await bcrypt.hash(password, 12)

  await prisma.user.update({
    where: { id: user.id },
    data: {
      password: hashed,
      // Any outstanding admin-issued temp password is void once self-service
      // reset succeeds, and both verification clocks restart.
      tempPassword: null,
      resetToken: null,
      resetTokenExp: null,
      loginVerifiedAt: null,
      stepUpVerifiedAt: null,
    },
  })

  // A password reset exists because the old password may be in someone else's
  // hands. Leaving their browser trusted would make the reset cosmetic.
  await revokeTrustedDevices(user.id)

  await logAudit({
    userId: user.id,
    userEmail: email,
    action: 'UPDATE',
    entity: 'User',
    entityId: user.id,
    ipAddress: ip,
  })

  return NextResponse.json({ message: 'Your password has been reset. You can sign in now.' })
}

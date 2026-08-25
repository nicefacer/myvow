import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import bcrypt from 'bcryptjs'
import { rateLimit } from '@/lib/rate-limit'
import { sendVerificationEmail, sendWelcomeEmail } from '@/lib/email'
import { createToken } from '@/lib/tokens'
import { verifyCapToken } from '@/lib/cap'
import { logAudit } from '@/lib/audit'
import { recordReferralConversion } from '@/lib/referrals'

export async function POST(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for') ?? 'unknown'
  const { success } = rateLimit({ key: `register:${ip}`, limit: 5, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  const body = await request.json()
  const { firstName, lastName, email, password, captchaToken, referralCode } = body

  // Captcha first — no account work happens for a failed challenge.
  const captcha = await verifyCapToken(captchaToken)
  if (!captcha.success) {
    return NextResponse.json({ error: captcha.error ?? 'Captcha verification failed' }, { status: 400 })
  }

  if (!firstName || !lastName || !email || !password) {
    return NextResponse.json({ error: 'All fields are required' }, { status: 400 })
  }

  if (password.length < 8) {
    return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
  }

  const normalizedEmail = String(email).trim().toLowerCase()

  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } })
  if (existing) {
    return NextResponse.json({ error: 'An account with this email already exists' }, { status: 409 })
  }

  const hashedPassword = await bcrypt.hash(password, 12)

  const user = await prisma.user.create({
    data: {
      firstName,
      lastName,
      email: normalizedEmail,
      password: hashedPassword,
      // New accounts must both verify their email and enrol a passkey before
      // they see a dashboard.
      isFirstLogin: true,
    },
  })

  await logAudit({
    userId: user.id,
    userEmail: normalizedEmail,
    action: 'CREATE',
    entity: 'User',
    entityId: user.id,
    ipAddress: ip,
  })

  // Attribute the ambassador referral, if the signup carried one.
  await recordReferralConversion(referralCode)

  // Verification email is the gate; the welcome note is a nicety.
  const token = await createToken('verify-email', normalizedEmail)
  try {
    await sendVerificationEmail({ to: normalizedEmail, name: firstName, token })
  } catch (err) {
    console.error('[register] verification email failed', err)
  }
  try {
    await sendWelcomeEmail({ to: normalizedEmail, name: firstName })
  } catch {
    /* non-fatal */
  }

  return NextResponse.json(
    {
      message: 'Account created. Check your email to confirm your address.',
      requiresVerification: true,
      email: normalizedEmail,
    },
    { status: 201 }
  )
}

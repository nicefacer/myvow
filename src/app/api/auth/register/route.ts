import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import bcrypt from 'bcryptjs'
import { rateLimit } from '@/lib/rate-limit'
import { sendVerificationEmail, sendWelcomeEmail } from '@/lib/email'
import { createToken } from '@/lib/tokens'
import { verifyCapToken } from '@/lib/cap'
import { logAudit } from '@/lib/audit'
import { recordReferralConversion } from '@/lib/referrals'
import { linkReferredFriend } from '@/lib/friends/referral-onboarding'
import { regionForCountry } from '@/lib/residency/regions'
import { sealIdentity } from '@/lib/identity'

export async function POST(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for') ?? 'unknown'
  const { success } = rateLimit({ key: `register:${ip}`, limit: 5, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  const body = await request.json()
  const { firstName, lastName, email, password, captchaToken, referralCode, residencyCountry } = body

  // Captcha first — no account work happens for a failed challenge.
  const captcha = await verifyCapToken(captchaToken)
  if (!captcha.success) {
    return NextResponse.json({ error: captcha.error ?? 'Captcha verification failed' }, { status: 400 })
  }

  if (!firstName || !lastName || !email || !password) {
    return NextResponse.json({ error: 'All fields are required' }, { status: 400 })
  }

  // Optional, and only ever a two-letter code. Left null when not supplied:
  // an undeclared country is visible as undeclared rather than silently
  // asserted to be the United States.
  const country =
    typeof residencyCountry === 'string' && /^[A-Za-z]{2}$/.test(residencyCountry.trim())
      ? residencyCountry.trim().toUpperCase()
      : null
  if (residencyCountry !== undefined && residencyCountry !== null && country === null) {
    return NextResponse.json({ error: 'Use a two-letter country code' }, { status: 400 })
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
      // Public pen name for any byline (blog posts, comments), set from the
      // name given at signup and editable later. Kept separate from the sealed
      // firstName/lastName so a public page never reads PHI.
      displayName: `${firstName} ${lastName}`.trim() || null,
      email: normalizedEmail,
      password: hashedPassword,
      // New accounts must both verify their email and enrol a passkey before
      // they see a dashboard.
      isFirstLogin: true,
      residencyCountry: country,
      // Derived, never taken from the request body: a user does not choose
      // which datacenter holds their data.
      dataRegion: regionForCountry(country),
    },
  })

  // Seal the identity at signup so users_phi is authoritative from the first
  // moment -- no window where a new account exists only in the plaintext
  // columns that are being retired. During the dual-read window the plaintext
  // columns above are still written (they are NOT NULL until the DROP); this
  // adds the sealed copy beside them. No contact address yet -- the member adds
  // it at the gate on first login.
  await sealIdentity({
    userId: user.id,
    firstName,
    lastName,
    email: normalizedEmail,
  })

  await logAudit({
    userId: user.id,
    userEmail: normalizedEmail,
    action: 'CREATE',
    entity: 'User',
    entityId: user.id,
    ipAddress: ip,
  })

  // Attribute the referral, if the signup carried one -- both the aggregate
  // counter and (Slice 5) the specific member, for the affiliate payout.
  await recordReferralConversion(referralCode, user.id)

  // Slice 14: auto mutual-friend the inviter + notify them (in-app + email).
  // Best-effort by construction -- linkReferredFriend never throws, so a
  // friendship/notify/email hiccup can never break registration.
  await linkReferredFriend(user.id, referralCode)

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

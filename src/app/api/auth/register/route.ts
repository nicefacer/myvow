import { NextRequest, NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { prisma } from '@/lib/prisma'
import bcrypt from 'bcryptjs'
import { rateLimit } from '@/lib/rate-limit'
import { brandForRequest, sendAccountVerificationEmail, sendAccountWelcomeEmail } from '@/lib/auth-brand'
import { createToken } from '@/lib/tokens'
import { verifyCapToken } from '@/lib/cap'
import { logAudit } from '@/lib/audit'
import { recordReferralConversion } from '@/lib/referrals'
import { linkReferredFriend } from '@/lib/friends/referral-onboarding'
import { regionForCountry } from '@/lib/residency/regions'
import { sealIdentity } from '@/lib/identity'

/**
 * Prisma failures that mean "the database was not reachable", as opposed to a
 * bug in this handler.
 *
 * Kept to the genuinely transient ones. P1000 (bad credentials) and P1010
 * (access denied) are configuration problems that will not fix themselves, so
 * telling the caller to try again in a moment would be a lie.
 */
const UNREACHABLE_PRISMA_CODES = new Set(['P1001', 'P1002', 'P1017'])

function databaseUnreachable(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false
  const { name, code } = err as { name?: unknown; code?: unknown }
  // Thrown when the client cannot establish a connection at all; it carries no
  // code, which is why the name is checked as well.
  if (name === 'PrismaClientInitializationError') return true
  return typeof code === 'string' && UNREACHABLE_PRISMA_CODES.has(code)
}

/**
 * The handler had no error handling, so an unreachable database escaped as
 * Next's default 500 with an EMPTY body -- and the register page, which reads
 * `data.error`, could only fall back to "Registration failed." The caller was
 * told nothing it could act on about a condition that clears by itself.
 *
 * Two answers, because they ask different things of the caller: an outage is
 * 503 and worth retrying in a moment, a bug is 500 and is not. Both are
 * generic by construction -- the real error is logged and never returned,
 * since a Prisma message can carry the database host or the DSN and this body
 * goes to an unauthenticated caller.
 */
export async function POST(request: NextRequest) {
  try {
    return await register(request)
  } catch (err) {
    console.error('[register] could not create the account', err)

    if (databaseUnreachable(err)) {
      return NextResponse.json(
        { error: 'We could not create your account just now. Please try again in a moment.' },
        { status: 503 }
      )
    }

    return NextResponse.json(
      { error: 'Something went wrong creating your account. Please contact support if this continues.' },
      { status: 500 }
    )
  }
}

async function register(request: NextRequest) {
  const ip = rateLimitIp(request.headers)
  const { success } = rateLimit({ key: `register:${ip}`, limit: 5, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  const body = await request.json()
  const { firstName, lastName, email, password, captchaToken, referralCode, residencyCountry, acceptedTerms } = body

  // Captcha first — no account work happens for a failed challenge.
  const captcha = await verifyCapToken(captchaToken)
  if (!captcha.success) {
    return NextResponse.json({ error: captcha.error ?? 'Captcha verification failed' }, { status: 400 })
  }

  if (!firstName || !lastName || !email || !password) {
    return NextResponse.json({ error: 'All fields are required' }, { status: 400 })
  }

  // The owner's rule (2026-11-06): nobody gets an account without ticking
  // the Terms box, including section 4a (AI makes mistakes). Checked here and
  // not only in the form, because the form is not the only thing that can
  // POST to this route. Strictly `true`: a string "false" is truthy.
  if (acceptedTerms !== true) {
    return NextResponse.json(
      { error: 'Please read and accept the Terms & Conditions to create an account.' },
      { status: 400 }
    )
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
      // New accounts must both verify their email and confirm a code before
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

  // The record that this person ticked the box, and when. The Terms carry
  // their own date line, so the version accepted is recoverable from the date.
  await logAudit({
    userId: user.id,
    userEmail: normalizedEmail,
    action: 'CREATE',
    entity: 'TermsAcceptance',
    entityId: user.id,
    changes: { acceptedTerms: { new: true } },
    ipAddress: ip,
    userAgent: request.headers.get('user-agent') ?? undefined,
  })

  // Attribute the referral, if the signup carried one -- both the aggregate
  // counter and (Slice 5) the specific member, for the affiliate payout.
  await recordReferralConversion(referralCode, user.id)

  // Slice 14: auto mutual-friend the inviter + notify them (in-app + email).
  // Best-effort by construction -- linkReferredFriend never throws, so a
  // friendship/notify/email hiccup can never break registration.
  await linkReferredFriend(user.id, referralCode)

  // Verification email is the gate; the welcome note is a nicety.
  //
  // Both are sent under the brand of the host this POST arrived on. This one
  // endpoint serves every front door -- /register on the main site and /signup
  // on chatrestore.<host> -- and it used to answer both as MyVow, so someone
  // who signed up for the model was sent MyVow's mail and a confirmation link
  // that landed them in the members area of the main site instead of the
  // workspace they came for. The account created is the same either way; only
  // the envelope and the link's host differ. See src/lib/auth-brand.ts.
  const brand = brandForRequest(request)
  const token = await createToken('verify-email', normalizedEmail)
  try {
    await sendAccountVerificationEmail({ brand, to: normalizedEmail, name: firstName, token })
  } catch (err) {
    console.error('[register] verification email failed', err)
  }
  try {
    await sendAccountWelcomeEmail({ brand, to: normalizedEmail, name: firstName })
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

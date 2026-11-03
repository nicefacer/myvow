/**
 * POST /api/auth/code/request { purpose } -- send this member a code.
 *
 * Requires the password session. A code is a SECOND factor: it can only be
 * asked for by someone who has already proved the first, and only ever for
 * their own account. That is why it is not NextAuth's VerificationToken table,
 * whose rows can be redeemed as a sign-in on their own.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { issueCode } from '@/lib/auth-code-store'
import { redactCode } from '@/lib/auth-code'
import { deliverCode } from '@/lib/auth-code-delivery'
import { brandForRequest } from '@/lib/auth-brand'

export const dynamic = 'force-dynamic'

const Body = z.object({ purpose: z.enum(['LOGIN', 'STEP_UP']) })

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Unrecognised request.' }, { status: 400 })
  }
  const { purpose } = parsed.data

  // Politeness, not protection: stops a stuck client from mailing a member
  // dozens of codes. It is NOT a security boundary. The limiter is an
  // in-memory Map whose check and increment are separate steps, so it races,
  // and it is per process, so it does nothing across serverless instances.
  // Guessing a code is bounded in the database instead (verifyCode gates on
  // attempts < MAX_ATTEMPTS inside its UPDATE), and this route never reveals
  // a code, so there is nothing here for a limiter to protect.
  //
  // Per account, not per IP: the session already names the account, and a
  // shared office address should not stop a colleague signing in.
  const limit = rateLimit({ key: `auth-code-request:${userId}`, limit: 5, windowMs: 15 * 60_000 })
  if (!limit.success) {
    return NextResponse.json(
      { error: 'Too many codes requested. Please wait a few minutes and try again.' },
      { status: 429 }
    )
  }

  // The channel is recorded as 'email' because that is the only one this
  // route asks for. What was actually reached comes back from deliverCode and
  // is what the member is told.
  const issued = await issueCode(userId, purpose, ['email'])
  if (!issued) {
    // An inactive account. Answered as a 403 rather than explained, because
    // there is nothing the member can do here and the reason is not ours to
    // put on a login screen.
    return NextResponse.json({ error: 'This account cannot sign in.' }, { status: 403 })
  }

  try {
    const { channels } = await deliverCode({
      userId,
      code: issued.code,
      purpose,
      expiresAt: issued.expiresAt,
      // Whose name the code arrives under, taken from the host that asked for
      // it. The gate is one shared page on every host (SHARED_PATHS), so
      // without this a ChatRestore sign-in is finished with MyVow's mail.
      brand: brandForRequest(req),
    })
    // The code itself is deliberately absent from this body.
    return NextResponse.json({
      sent: true,
      expiresAt: issued.expiresAt.toISOString(),
      channels,
    })
  } catch (err) {
    // deliverCode throws when no channel was reached (for example, SMTP is not
    // configured). Nothing was delivered, so the row must not stay live: a
    // member watching a countdown for a message that never arrives would type
    // a code they never received, and burn attempts doing it. The member gets
    // a sentence they can act on rather than a bare 500.
    // Logged without the code.
    await prisma.authCode
      .updateMany({ where: { userId, purpose, consumedAt: null }, data: { consumedAt: new Date() } })
      .catch((e) =>
        // If this write fails the row stays live -- the stranded-member state
        // this branch exists to prevent -- so it must leave a trace. Message
        // only, never the code.
        console.error('[auth-code] could not consume undelivered code', e instanceof Error ? e.message : e)
      )
    // A provider error can echo the message body it rejected, and that body is
    // the code. Scrub the plaintext before the message reaches a log line.
    console.error(
      '[auth-code] request could not deliver',
      redactCode(err instanceof Error ? err.message : err, issued.code)
    )
    return NextResponse.json(
      { error: 'We could not send your code just now. Please try again in a moment.' },
      { status: 503 }
    )
  }
}

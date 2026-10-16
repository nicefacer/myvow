/**
 * POST /api/auth/code/verify { purpose, code, remember? } -- redeem a code.
 *
 * On success the store stamps the timestamp the purpose owns, and a LOGIN
 * success may also trust this browser. The client then refreshes its session;
 * the JWT callback re-reads the database and only then does middleware open
 * the portal. Nothing this route returns can satisfy a factor on its own.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { rateLimit } from '@/lib/rate-limit'
import { verifyCode, type VerifyResult } from '@/lib/auth-code-store'
import {
  TRUSTED_DEVICE_COOKIE,
  cookieOptions,
  deviceLabel,
  mintTrustedDevice,
  trustWindowMs,
} from '@/lib/trusted-device'

export const dynamic = 'force-dynamic'

const Body = z.object({
  purpose: z.enum(['LOGIN', 'STEP_UP']),
  code: z.string().min(1).max(32),
  /** Whether the member asked us to remember this browser. */
  remember: z.boolean().optional(),
})

/**
 * What the member is told, per failure.
 *
 * Each one names the thing they can act on. A member told only "that did not
 * work" retries a superseded code and concludes the product is broken -- and
 * since this is their own account, reached with their own password, there is
 * nobody on the other side of these sentences who does not already know which
 * case they are in.
 *
 * Exhaustive on purpose, with no default: a sixth reason added to the store
 * must fail the typecheck here rather than quietly read as "no code".
 */
function explain(reason: Exclude<VerifyResult, { ok: true }>['reason']): string {
  switch (reason) {
    case 'superseded':
      return 'That code was replaced by a newer one. Please enter the most recent code we sent.'
    case 'expired':
      return 'That code has expired. Sign in again and we will send you a new one.'
    case 'mismatch':
      return 'That code did not match. Please check the digits and try again.'
    case 'locked_out':
      return 'Too many attempts on that code. Sign in again to get a new one.'
    case 'no_code':
      return 'There is no code waiting to be entered. Sign in again to get a new one.'
  }
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  const userId = (session?.user as { id?: string } | undefined)?.id
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ verified: false, error: 'Unrecognised request.' }, { status: 400 })
  }
  const { purpose, code, remember } = parsed.data

  // Politeness, not protection: it is NOT what caps guessing. The limiter is
  // an in-memory Map whose check and increment are separate steps, so it
  // races, and it is per process, so it does nothing across serverless
  // instances. The real cap is in the database: verifyCode counts a wrong
  // guess with an UPDATE that only matches while attempts < MAX_ATTEMPTS, so
  // the code space cannot be ground however many requests arrive at once.
  const limit = rateLimit({ key: `auth-code-verify:${userId}`, limit: 20, windowMs: 15 * 60_000 })
  if (!limit.success) {
    return NextResponse.json(
      { verified: false, error: 'Too many attempts. Please wait a few minutes and try again.' },
      { status: 429 }
    )
  }

  // Scoped by the session's userId and by nothing the body says.
  const result = await verifyCode(userId, purpose, code)
  if (!result.ok) {
    return NextResponse.json(
      { verified: false, reason: result.reason, error: explain(result.reason) },
      { status: 400 }
    )
  }

  const res = NextResponse.json({ verified: true })

  // Only a LOGIN code may trust a browser, and only when asked. A STEP_UP is
  // the gate on counseling the member fled; trusting the browser for it would
  // defeat the gate.
  if (purpose === 'LOGIN' && remember) {
    // The code is already spent and the login factor already stamped. Failing
    // to remember the browser is a lost convenience, so it must not turn a
    // successful verification into an error the member cannot retry (the code
    // is gone). They will simply be asked for a code next time.
    try {
      const token = await mintTrustedDevice(userId, deviceLabel(req.headers.get('user-agent')))
      if (token) {
        res.cookies.set(TRUSTED_DEVICE_COOKIE, token, cookieOptions(trustWindowMs()))
      }
    } catch (err) {
      console.error('[auth-code] could not remember device', err instanceof Error ? err.message : err)
    }
  }

  return res
}

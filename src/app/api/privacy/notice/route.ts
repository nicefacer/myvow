import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { recordNppAcknowledgement } from '@/lib/consent'
import { rateLimit } from '@/lib/rate-limit'

/**
 * Records that a member was given the clinical Notice of Privacy Practices.
 *
 * Takes no body, deliberately. The subject comes from the session and the
 * notice from the ledger, so there is nothing here a client could assert about
 * who acknowledged what -- a subjectId in the request would decide whose
 * acknowledgement is recorded, and a body naming a document would let a caller
 * pick which text they are recorded as having read.
 *
 * Shaped after /api/chatrestore/consent: the same session lookup, the same
 * `{ code, error }` refusal, the same ip and user-agent extraction. The gates
 * that send a member here read `code`, and a route that spelled its refusals
 * differently would be handled by nothing.
 */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) {
    return NextResponse.json(
      { code: 'AUTH_REQUIRED', error: 'Please sign in first.' },
      { status: 401 }
    )
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: { subjectId: true },
  })
  // An account with no subjectId was never provisioned for counseling. An
  // acknowledgement recorded against nothing is a row nobody can attribute
  // back to a person, which is the one thing this record exists to do.
  if (!user?.subjectId) {
    return NextResponse.json(
      { code: 'AUTH_REQUIRED', error: 'Please sign in first.' },
      { status: 401 }
    )
  }

  const limited = rateLimit({ key: `npp:${user.subjectId}`, limit: 5, windowMs: 60_000 })
  if (!limited.success) {
    return NextResponse.json(
      { code: 'RATE_LIMITED', error: 'Too many attempts. Give it a moment.' },
      { status: 429 }
    )
  }

  try {
    await recordNppAcknowledgement({
      subjectId: user.subjectId,
      // Trimmed to what the columns can hold, in the same shape
      // /api/counseling/consent uses. x-forwarded-for is a list -- two IPv6
      // hops is 79 characters against a VarChar(45) -- and a user agent has no
      // length limit at all. Untrimmed, Postgres raises 22001, Prisma raises
      // P2000, the duplicate check below does not match it, and the member
      // gets a 500. That member can then never record an acknowledgement, so
      // every clinical session they try to open is refused NPP_REQUIRED
      // forever, one member at a time, with no firewall row to show for it
      // because a 500 is not a refusal.
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: req.headers.get('user-agent')?.slice(0, 300) ?? null,
    })
  } catch (err) {
    // A double-submit is the member acknowledging twice, and acknowledged is
    // the outcome either way. The partial unique index makes the second write
    // a no-op rather than a second row in an append-only table nobody can
    // clean up afterwards.
    const duplicate =
      err instanceof Error &&
      (err.message.includes('Unique constraint') || (err as { code?: string }).code === 'P2002')
    if (!duplicate) {
      // Everything else is real: an altered notice, a database that is down.
      // The message can carry a document id and a pair of hashes, so it is
      // logged rather than returned, and the member is never told they
      // acknowledged something that was not recorded.
      console.error('[npp] failed to record acknowledgement', err)
      return NextResponse.json(
        {
          code: 'NOTICE_UNAVAILABLE',
          error: 'We could not record that just now. Please try again or contact support.',
        },
        { status: 500 }
      )
    }
  }

  return NextResponse.json({ acknowledged: true })
}

import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { rateLimit } from '@/lib/rate-limit'
import { clientIpFrom, userAgentFrom } from '@/lib/client-headers'
import {
  REASON_MAX_LENGTH,
  REASON_MIN_LENGTH,
  revealIdentity,
} from '@/lib/reviews/reveal'

/**
 * Ask who a case belongs to.
 *
 * The queue at /api/admin/reviews answers with subject tokens and clinical
 * context and no names. This is the deliberate exception, and everything about
 * it is shaped so that using it costs something: a stated reason, a rate limit,
 * and a row in an append-only table that names the reviewer who asked.
 */

const STAFF_ROLES = ['STAFF', 'ADMIN', 'SUPER_ADMIN']

/**
 * The reason, trimmed before it is measured.
 *
 * Measuring the untrimmed string would admit ten spaces, which the database
 * CHECK then rejects -- and a reviewer would see a 500 for something they could
 * have fixed had anyone told them what was wrong. The bounds come from the
 * module that owns them so this schema and the CHECK constraint cannot drift.
 */
const bodySchema = z.object({
  reason: z.string().trim().min(REASON_MIN_LENGTH).max(REASON_MAX_LENGTH),
})

/**
 * A reviewer works one case at a time, so this ceiling is far above any human
 * pace and far below a script walking the queue turning every subject token
 * into a name. Keyed on the staff member rather than the address: the point is
 * to bound what one account can extract, and an account that changes networks
 * halfway through is the same account.
 */
const REVEALS_PER_MINUTE = 10

export async function POST(
  req: NextRequest | Request,
  { params }: { params: Promise<{ reviewId: string }> }
) {
  const { reviewId } = await params

  const session = await getServerSession(authOptions)
  const staffUserId = (session?.user as { id?: string } | undefined)?.id
  const role = (session?.user as { role?: string } | undefined)?.role
  // 401 for a signed-in member too, matching the rest of the admin surface. A
  // 403 here would confirm to any member that the endpoint exists and that the
  // review id they guessed is a real case.
  if (!session || !staffUserId || !STAFF_ROLES.includes(role ?? '')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const limited = rateLimit({
    key: `review-identity:${staffUserId}`,
    limit: REVEALS_PER_MINUTE,
    windowMs: 60_000,
  })
  if (!limited.success) {
    return NextResponse.json({ error: 'Too many identity reveals' }, { status: 429 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: `Revealing a member's identity needs a stated reason of at least ${REASON_MIN_LENGTH} characters.`,
      },
      { status: 400 }
    )
  }

  try {
    // Through the helpers, never off the raw headers: these columns are
    // VarChar(45) and VarChar(300) and Postgres raises rather than truncating,
    // so an over-long x-forwarded-for would fail the log write -- and a failed
    // log write means, by design, no identity returned. One member behind a
    // long proxy chain would become permanently unidentifiable.
    const identity = await revealIdentity({
      reviewId,
      staffUserId,
      reason: parsed.data.reason,
      ipAddress: clientIpFrom(req.headers),
      userAgent: userAgentFrom(req.headers),
    })

    // The three fields and nothing else. Notably not the subject token: a
    // response pairing the pseudonym with the name it stands for would undo the
    // separation the queue was rebuilt around, in the one response allowed to
    // carry either.
    return NextResponse.json({
      firstName: identity.firstName,
      lastName: identity.lastName,
      email: identity.email,
    })
  } catch (error) {
    // Branched on `name` rather than `instanceof`, because this route and the
    // module can end up holding separate copies of the class across a bundler
    // boundary and `name` survives that.
    const name = (error as Error)?.name
    if (name === 'RevealReasonError') {
      return NextResponse.json({ error: (error as Error).message }, { status: 400 })
    }
    if (name === 'ReviewNotFoundError') {
      return NextResponse.json({ error: 'No such review' }, { status: 404 })
    }
    // Deliberately terse, and deliberately not the caught error: a failure in
    // here can carry a member's name in its message, and an error body is the
    // last place identity should surface after all this trouble to withhold it.
    console.error('[reviews] identity reveal failed', error)
    return NextResponse.json({ error: 'Could not reveal that identity' }, { status: 500 })
  }
}

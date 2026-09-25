import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { rateLimit } from '@/lib/rate-limit'
import { clientIpFrom, userAgentFrom } from '@/lib/client-headers'
import {
  REASON_MAX_LENGTH,
  REASON_MIN_LENGTH,
  REVEAL_SURFACES,
  revealMemberIdentity,
} from '@/lib/identity-reveal'
import { STAFF_ROLES } from '@/lib/reviews/transition-response'

/**
 * Ask who a pseudonymous admin-list row belongs to.
 *
 * The general counterpart to /api/admin/reviews/[reviewId]/identity, which does
 * this for one clinical case. The admin lists answer with subject tokens and
 * operational columns and no names; this is the deliberate exception, shaped so
 * that using it costs something: a stated reason, a rate limit, and a row in an
 * append-only table that names the staff member who asked, whose identity, and
 * from which surface.
 */

const bodySchema = z.object({
  userId: z.string().min(1),
  surface: z.enum(REVEAL_SURFACES),
  reason: z.string().trim().min(REASON_MIN_LENGTH).max(REASON_MAX_LENGTH),
})

/** The 400 body, matched to the cause, so a staff member can act on it. */
function rejection(error: z.ZodError): string {
  const issue = error.issues.find((c) => c.path[0] === 'reason')
  if (issue?.code === 'too_big') {
    return `A stated reason is at most ${REASON_MAX_LENGTH} characters.`
  }
  if (issue?.code === 'too_small') {
    return `Revealing an identity needs a stated reason of at least ${REASON_MIN_LENGTH} characters.`
  }
  if (error.issues.some((c) => c.path[0] === 'surface')) {
    return 'Unrecognised reveal surface.'
  }
  if (error.issues.some((c) => c.path[0] === 'userId')) {
    return 'A user to reveal is required.'
  }
  return 'Revealing an identity needs a stated reason in the request body.'
}

/**
 * Far above any human pace, far below a script turning a whole list of subject
 * tokens into names. Keyed on the staff member, not the address: the point is to
 * bound what one account can extract.
 */
const REVEALS_PER_MINUTE = 10

export async function POST(req: NextRequest | Request) {
  const session = await getServerSession(authOptions)
  const staffUserId = (session?.user as { id?: string } | undefined)?.id
  const role = (session?.user as { role?: string } | undefined)?.role
  // 401 for a signed-in member too, matching the rest of the admin surface: a
  // 403 would confirm the endpoint exists and that a guessed user id is real.
  if (!session || !staffUserId || !STAFF_ROLES.includes(role ?? '')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: rejection(parsed.error) }, { status: 400 })
  }

  // Counted after validation: what is budgeted is bulk identity extraction, and
  // a request that failed the reason check extracted nothing.
  const limited = rateLimit({
    key: `identity-reveal:${staffUserId}`,
    limit: REVEALS_PER_MINUTE,
    windowMs: 60_000,
  })
  if (!limited.success) {
    return NextResponse.json({ error: 'Too many identity reveals' }, { status: 429 })
  }

  try {
    const identity = await revealMemberIdentity({
      userId: parsed.data.userId,
      staffUserId,
      surface: parsed.data.surface,
      reason: parsed.data.reason,
      // Through the helpers, never off raw headers: the columns are VarChar and
      // Postgres raises rather than truncating, so an over-long value would fail
      // the log write -- which by design means no identity returned.
      ipAddress: clientIpFrom(req.headers),
      userAgent: userAgentFrom(req.headers),
    })

    // The three fields and nothing else -- notably not the subject token.
    return NextResponse.json({
      firstName: identity.firstName,
      lastName: identity.lastName,
      email: identity.email,
    })
  } catch (error) {
    const name = (error as Error)?.name
    if (name === 'RevealReasonError') {
      return NextResponse.json({ error: (error as Error).message }, { status: 400 })
    }
    if (name === 'RevealUserNotFoundError') {
      return NextResponse.json({ error: 'No such user' }, { status: 404 })
    }
    // Neither the response nor the log carries the caught error: a Prisma
    // constraint violation quotes the offending values, which on this path are a
    // person's name and email. Record the shape and the keys to find the request
    // again, never what the database chose to put in a message.
    const code = (error as { code?: string })?.code
    console.error('[identity] reveal failed', {
      staffUserId,
      surface: parsed.data.surface,
      error: name ?? 'unknown',
      code: code ?? null,
    })
    return NextResponse.json({ error: 'Could not reveal that identity' }, { status: 500 })
  }
}

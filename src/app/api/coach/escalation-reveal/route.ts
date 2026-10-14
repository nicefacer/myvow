import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { withRls } from '@/lib/rls'
import { rateLimit } from '@/lib/rate-limit'
import { clientIpFrom, userAgentFrom } from '@/lib/client-headers'
import { sessionCoachUser } from '@/lib/coach-profile'
import { REASON_MAX_LENGTH, REASON_MIN_LENGTH, revealMemberIdentity } from '@/lib/identity-reveal'

/**
 * A coach naming the member behind a chat-assistant crisis escalation, so they
 * can respond.
 *
 * This is the coach counterpart to /api/admin/identity/reveal (which is staff
 * only). It exists because the escalation-routing rule sends CHAT_ASSISTANT
 * escalations to coaches, not staff -- so a coach must be able to reveal, but
 * only for those, and only while the escalation is live. Every other identity
 * reveal stays with staff.
 *
 * The same accountability as the staff reveal: a stated reason, a rate limit,
 * and a row in the append-only identity_access_events (surface 'escalation')
 * naming the coach who asked.
 */

const bodySchema = z.object({
  userId: z.string().min(1),
  reason: z.string().trim().min(REASON_MIN_LENGTH).max(REASON_MAX_LENGTH),
})

const REVEALS_PER_MINUTE = 10

export async function POST(req: NextRequest | Request) {
  const session = await getServerSession(authOptions)
  const coachUserId = (session?.user as { id?: string } | undefined)?.id
  // Must be a signed-in coach: sessionCoachUser confirms a coach profile exists.
  // 401 (not 403) for anyone else, matching the rest of the surface -- a 403
  // would confirm the endpoint exists to a probing member.
  const coach = coachUserId ? await sessionCoachUser() : null
  if (!coachUserId || !coach) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    const tooShort = parsed.error.issues.some((i) => i.path[0] === 'reason' && i.code === 'too_small')
    return NextResponse.json(
      {
        error: tooShort
          ? `Revealing a member's identity needs a stated reason of at least ${REASON_MIN_LENGTH} characters.`
          : 'A user and a stated reason are required.',
      },
      { status: 400 }
    )
  }

  const limited = rateLimit({ key: `escalation-reveal:${coachUserId}`, limit: REVEALS_PER_MINUTE, windowMs: 60_000 })
  if (!limited.success) {
    return NextResponse.json({ error: 'Too many identity reveals' }, { status: 429 })
  }

  // A coach may reveal ONLY for a live chat-assistant escalation. A member with
  // no such escalation on their case -- or one that came from support, which is
  // staff's to work -- is not revealable here. Checked by keys only, so this
  // read names nobody; the reveal itself is what is logged.
  // Matches the covenant_case_profiles_coach_chat_escalation RLS policy
  // exactly (Slice 7): a COACH may see a case only while it carries a live
  // chat-assistant escalation. Read through the restricted app role rather
  // than the elevated one, so a bug here fails closed at the DB layer too.
  const escalated = await withRls(coachUserId, 'COACH', (tx) =>
    tx.covenantCaseProfile.findFirst({
      where: {
        userId: parsed.data.userId,
        escalationStatus: 'PENDING',
        escalationSource: 'CHAT_ASSISTANT',
      },
      select: { id: true },
    })
  )
  if (!escalated) {
    return NextResponse.json(
      { error: 'No active chat escalation for that member to reveal.' },
      { status: 404 }
    )
  }

  try {
    const identity = await revealMemberIdentity({
      userId: parsed.data.userId,
      staffUserId: coachUserId,
      surface: 'escalation',
      reason: parsed.data.reason,
      ipAddress: clientIpFrom(req.headers),
      userAgent: userAgentFrom(req.headers),
    })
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
    console.error('[coach] escalation reveal failed', {
      coachUserId,
      error: name ?? 'unknown',
      code: (error as { code?: string })?.code ?? null,
    })
    return NextResponse.json({ error: 'Could not reveal that identity' }, { status: 500 })
  }
}

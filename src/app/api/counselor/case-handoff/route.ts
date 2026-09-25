import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { proposeHandoff, cancelHandoff } from '@/lib/counselor/case-handoff'

export const dynamic = 'force-dynamic'

/** The Counselor the signed-in user acts as, or null. */
async function actingCounselor(): Promise<{ id: string; userId: string } | null> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return null
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!user) return null
  const counselor = await prisma.counselor.findUnique({
    where: { userId: user.id },
    select: { id: true },
  })
  return counselor ? { id: counselor.id, userId: user.id } : null
}

const proposeSchema = z.object({
  sessionId: z.string().uuid(),
  toCounselorId: z.string().uuid(),
  // A short, non-clinical reason. Clinical detail is PHI and does not belong in
  // a transfer record.
  reason: z.string().trim().min(1).max(300),
})

const PROPOSE_STATUS: Record<string, number> = {
  session_not_found: 404,
  not_active: 409,
  not_your_case: 403,
  self_handoff: 400,
  target_not_found: 404,
  target_not_approved: 409,
  provider_mismatch: 409,
  already_proposed: 409,
}

const PROPOSE_MESSAGE: Record<string, string> = {
  session_not_found: 'No such session.',
  not_active: 'This case is not active, so it cannot be handed off.',
  not_your_case: 'You can only hand off a case you currently hold.',
  self_handoff: 'You cannot hand a case off to yourself.',
  target_not_found: 'No such counselor.',
  target_not_approved: 'That counselor is not approved to take cases.',
  provider_mismatch: 'A case can only be handed to a counselor of the same type.',
  already_proposed: 'A handoff for this case is already awaiting the client.',
}

/** POST /api/counselor/case-handoff -- propose a handoff of a case you hold. */
export async function POST(req: Request) {
  const actor = await actingCounselor()
  if (!actor) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = proposeSchema.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please check the handoff fields.' }, { status: 400 })
  }

  const result = await proposeHandoff({
    sessionId: parsed.data.sessionId,
    fromCounselorId: actor.id,
    toCounselorId: parsed.data.toCounselorId,
    reason: parsed.data.reason,
    initiatedByUserId: actor.userId,
  })
  if (!result.ok) {
    return NextResponse.json(
      { error: PROPOSE_MESSAGE[result.reason], reason: result.reason },
      { status: PROPOSE_STATUS[result.reason] }
    )
  }
  return NextResponse.json({ handoffId: result.handoffId }, { status: 201 })
}

/** DELETE /api/counselor/case-handoff -- withdraw a proposal you made. */
export async function DELETE(req: Request) {
  const actor = await actingCounselor()
  if (!actor) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = z.object({ handoffId: z.string().uuid() }).safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: 'A handoffId is required.' }, { status: 400 })

  const result = await cancelHandoff({ handoffId: parsed.data.handoffId, actingCounselorId: actor.id })
  if (!result.ok) {
    const status = result.reason === 'not_found' ? 404 : result.reason === 'not_yours' ? 403 : 409
    const message =
      result.reason === 'not_found'
        ? 'No such handoff.'
        : result.reason === 'not_yours'
          ? 'You can only withdraw a handoff you proposed.'
          : 'This handoff is no longer open.'
    return NextResponse.json({ error: message }, { status })
  }
  return NextResponse.json({ ok: true })
}

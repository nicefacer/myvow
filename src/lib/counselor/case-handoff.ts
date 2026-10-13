/**
 * Handing a client's case from one counselor to another.
 *
 * The hard constraint is the per-engagement consent guarantee: a client's
 * EngagementConsent is frozen to the counselor it was given for, and a session
 * carries exactly one (consentId is @unique). So a handoff must NOT move the
 * session's counselorId -- that would attach a client's consent-for-A to
 * counselor B, giving B a client who never agreed to them.
 *
 * A handoff is therefore a recorded PROPOSAL, not a transfer. proposeHandoff
 * writes an append-only CaseHandoff and notifies the client; the client accepts
 * or declines; and the actual access change follows the ordinary consent flow,
 * where the client consents to counselor B and a new session is opened. Counselor
 * B gains nothing to the case until then. This is what stops "handoff" from
 * becoming a back door around consent.
 *
 * A handoff may only be proposed by the session's current counselor, only to an
 * approved counselor of the same provider type (a clinical case cannot be handed
 * to a pastoral coach -- different legal regime), and never to oneself.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

export type ProposeResult =
  | { ok: true; handoffId: string }
  | {
      ok: false
      reason:
        | 'session_not_found'
        | 'not_active'
        | 'not_your_case'
        | 'self_handoff'
        | 'target_not_found'
        | 'target_not_approved'
        | 'provider_mismatch'
        | 'already_proposed'
    }

/**
 * Proposes a handoff of a session's case to another counselor.
 *
 * Validates ownership, the target's approval and provider-type compatibility,
 * and that no proposal is already open for the session, then records the
 * proposal and notifies the client. It does not touch counselorId.
 */
export async function proposeHandoff(input: {
  sessionId: string
  fromCounselorId: string
  toCounselorId: string
  reason: string
  initiatedByUserId?: string
}): Promise<ProposeResult> {
  if (input.fromCounselorId === input.toCounselorId) {
    return { ok: false, reason: 'self_handoff' }
  }

  const session = await prisma.counselingSession.findUnique({
    where: { id: input.sessionId },
    select: { id: true, subjectId: true, counselorId: true, status: true, providerTypeAtMatch: true },
  })
  if (!session) return { ok: false, reason: 'session_not_found' }
  if (session.status !== 'ACTIVE') return { ok: false, reason: 'not_active' }
  // Only the counselor who currently holds the case may hand it off.
  if (session.counselorId !== input.fromCounselorId) return { ok: false, reason: 'not_your_case' }

  const target = await prisma.counselor.findUnique({
    where: { id: input.toCounselorId },
    select: { id: true, isApproved: true, providerType: true },
  })
  if (!target) return { ok: false, reason: 'target_not_found' }
  if (!target.isApproved) return { ok: false, reason: 'target_not_approved' }
  // A clinical case stays clinical; the legal regime the client consented under
  // must not change through a handoff.
  if (target.providerType !== session.providerTypeAtMatch) {
    return { ok: false, reason: 'provider_mismatch' }
  }

  const openProposal = await prisma.caseHandoff.findFirst({
    where: { counselingSessionId: session.id, status: 'PROPOSED' },
    select: { id: true },
  })
  if (openProposal) return { ok: false, reason: 'already_proposed' }

  const handoff = await prisma.caseHandoff.create({
    data: {
      subjectId: session.subjectId,
      counselingSessionId: session.id,
      fromCounselorId: input.fromCounselorId,
      toCounselorId: input.toCounselorId,
      reason: input.reason,
      initiatedByUserId: input.initiatedByUserId,
    },
    select: { id: true },
  })

  await notifyClient(
    session.subjectId,
    'Your counselor has proposed a handoff',
    'Your counselor has proposed transferring your care to another counselor. You choose whether to accept; nothing moves until you do.'
  )

  return { ok: true, handoffId: handoff.id }
}

export type RespondResult =
  | { ok: true; status: 'ACCEPTED' | 'DECLINED' }
  | { ok: false; reason: 'not_found' | 'not_open' | 'not_your_case' }

/**
 * The client accepts or declines a proposed handoff.
 *
 * Only the client the case belongs to may respond -- verified by matching the
 * acting user's subjectId to the handoff's. Accepting records agreement and
 * notifies the receiving counselor to open a new, consented engagement; it does
 * NOT itself grant access. Declining closes the proposal.
 */
export async function respondToHandoff(input: {
  handoffId: string
  actingUserId: string
  accept: boolean
}): Promise<RespondResult> {
  const handoff = await prisma.caseHandoff.findUnique({
    where: { id: input.handoffId },
    select: { id: true, subjectId: true, status: true },
  })
  if (!handoff) return { ok: false, reason: 'not_found' }
  if (handoff.status !== 'PROPOSED') return { ok: false, reason: 'not_open' }

  const actor = await prisma.user.findUnique({
    where: { id: input.actingUserId },
    select: { subjectId: true },
  })
  if (!actor || actor.subjectId !== handoff.subjectId) {
    return { ok: false, reason: 'not_your_case' }
  }

  const status = input.accept ? 'ACCEPTED' : 'DECLINED'
  await prisma.caseHandoff.update({
    where: { id: handoff.id },
    data: { status, respondedAt: new Date() },
  })
  return { ok: true, status }
}

export type CancelResult = { ok: true } | { ok: false; reason: 'not_found' | 'not_open' | 'not_yours' }

/** The proposing counselor withdraws a still-open proposal. */
export async function cancelHandoff(input: {
  handoffId: string
  actingCounselorId: string
}): Promise<CancelResult> {
  const handoff = await prisma.caseHandoff.findUnique({
    where: { id: input.handoffId },
    select: { id: true, status: true, fromCounselorId: true },
  })
  if (!handoff) return { ok: false, reason: 'not_found' }
  if (handoff.status !== 'PROPOSED') return { ok: false, reason: 'not_open' }
  if (handoff.fromCounselorId !== input.actingCounselorId) return { ok: false, reason: 'not_yours' }

  await prisma.caseHandoff.update({
    where: { id: handoff.id },
    data: { status: 'CANCELLED', respondedAt: new Date() },
  })
  return { ok: true }
}

/**
 * Notifies the client behind a subject token.
 *
 * The subject-to-user resolution happens server-side only, to place a
 * notification; neither counselor sees it, so a handoff never reveals the
 * client's identity to either party. Best-effort: a failed notification must
 * not roll back a recorded handoff.
 */
async function notifyClient(subjectId: string, title: string, message: string): Promise<void> {
  try {
    const user = await prisma.user.findFirst({ where: { subjectId }, select: { id: true } })
    if (!user) return
    // DELIBERATELY in-app only, and NOT through notify().
    //
    // Slice 23 moved the other direct notification writes onto notify() so
    // they honour the person's email and push preferences. This one stays
    // where it is. notify() would put "Your counselor has proposed a
    // handoff" in an email subject line and a push payload on a lock screen,
    // and that discloses to anyone near the person's inbox or phone that
    // they are in counselling. The notification body here is already
    // scrubbed of case detail; the existence of the message is the
    // disclosure, and an in-app row is the only channel where the person
    // chooses when it is read.
    //
    // If this is ever revisited, it needs a counselling-specific category
    // whose email and push defaults are off and which the preferences UI
    // explains, not a straight swap to notify().
    await prisma.notification.create({
      data: { userId: user.id, type: 'system', title, message, link: '/client/dashboard' },
    })
  } catch (err) {
    console.error('[case-handoff] client notification failed', err)
  }
}

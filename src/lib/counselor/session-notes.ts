/**
 * Between-sessions notes: drafting, releasing, withdrawing, and counselor reads.
 *
 * The one artefact on this platform that crosses the lane separation in
 * prisma/schema.prisma -- a summary of the member's solo ChatRestore activity,
 * handed to the counselor who already holds their engagement. Everything here
 * follows from who is allowed to move it across:
 *
 *   The MEMBER drafts and releases. A note is born DRAFT and the counselor
 *   cannot see it. Releasing is an act of the person the note describes, and
 *   withdrawing it is too.
 *
 *   The COUNSELOR only reads, only when released, and only for an engagement
 *   they currently hold. Every read is logged append-only.
 *
 *   The PLATFORM never releases on anybody's behalf. There is no admin path
 *   into this file, deliberately: "staff shared your case file with your
 *   therapist for you" is the failure this design exists to make impossible.
 *
 * Visibility is derived from `status` on every single read rather than granted
 * once, which is what makes withdrawal take effect immediately instead of
 * whenever some cached grant happens to lapse -- the same reasoning as the
 * re-read of the access-grant row in src/app/roadmap/page.tsx.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { notify } from '@/lib/notifications/notify'
import { decryptFromBytes, encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import { permitsClinicalArtifacts } from '@/lib/ai-chat-crypto'
import { canTransition, isVisibleToCounselor } from '@/lib/counselor/session-note-state'
import {
  SESSION_NOTE_GENERATOR_VERSION,
  formatSessionNote,
  type SessionNoteCaseSnapshot,
  type SessionNotePeriodActivity,
} from '@/lib/counselor/session-note-body'

/** How much the member may write to their counselor alongside the summary. */
export const MEMBER_NOTE_MAX = 2000

export type DraftResult =
  | { ok: true; noteId: string; periodStart: Date; periodEnd: Date }
  | {
      ok: false
      reason:
        | 'user_not_found'
        | 'session_not_found'
        | 'not_active'
        | 'not_your_session'
        | 'no_case_profile'
        | 'context_not_personal'
        | 'draft_already_open'
    }

/**
 * Drafts a note for the member's own engagement. Nothing is shared by this.
 *
 * The period runs from the end of the last note the member released on this
 * engagement -- or the engagement's opening if there is none -- to now, so
 * consecutive notes tile the engagement without overlapping. A draft that was
 * never released does not move the window: it was never shown to anybody, so
 * the ground it covered has not yet been reported.
 */
export async function draftNote(input: {
  actingUserId: string
  counselingSessionId: string
  memberNote?: string | null
}): Promise<DraftResult> {
  const user = await prisma.user.findUnique({
    where: { id: input.actingUserId },
    select: { id: true, subjectId: true },
  })
  if (!user?.subjectId) return { ok: false, reason: 'user_not_found' }

  const session = await prisma.counselingSession.findUnique({
    where: { id: input.counselingSessionId },
    select: { id: true, subjectId: true, status: true, openedAt: true },
  })
  if (!session) return { ok: false, reason: 'session_not_found' }
  // Checked before status, so a member cannot learn the state of somebody
  // else's engagement by comparing error codes.
  if (session.subjectId !== user.subjectId) return { ok: false, reason: 'not_your_session' }
  if (session.status !== 'ACTIVE') return { ok: false, reason: 'not_active' }

  const profile = await prisma.covenantCaseProfile.findUnique({
    where: { userId: user.id },
    select: {
      id: true,
      riskLevel: true,
      crisisClassification: true,
      activePathway: true,
      pathwayDay: true,
      escalationStatus: true,
      assessmentData: true,
      originContextClass: true,
    },
  })
  if (!profile) return { ok: false, reason: 'no_case_profile' }
  // The same gate the clinical artifacts themselves sit behind. A coach
  // reasoning about a client, or an admin testing the assistant, must not be
  // able to post that thread's contents to a counselor as their own case.
  if (!permitsClinicalArtifacts(profile.originContextClass)) {
    return { ok: false, reason: 'context_not_personal' }
  }

  // NOT gated on profile.consentAcknowledgedAt, and the choice is arguable
  // enough to record. That column means "this person agreed to a clinical
  // record being kept", and a null predates consent capture. The reading that
  // would block here is that a record assembled without consent should not then
  // be synthesised into a document for a clinician. The reading taken instead:
  // the member's own release of this specific note, to this specific
  // counsellor, logged, and withdrawable, is a narrower and better-informed
  // consent than the blanket one -- and blocking would leave the members with
  // the oldest profiles unable to share anything, for a reason they could not
  // act on. Revisit if the retention policy ever treats a released note as
  // establishing the clinical record itself.

  const openDraft = await prisma.counselorSessionNote.findFirst({
    where: { counselingSessionId: session.id, status: 'DRAFT' },
    select: { id: true },
  })
  // One at a time. Two drafts covering overlapping periods would leave the
  // member choosing between near-identical documents with no way to tell them
  // apart, and the second release would silently contradict the first.
  if (openDraft) return { ok: false, reason: 'draft_already_open' }

  const lastReleased = await prisma.counselorSessionNote.findFirst({
    where: { counselingSessionId: session.id, status: { in: ['RELEASED', 'REVOKED'] } },
    orderBy: { periodEnd: 'desc' },
    select: { periodEnd: true },
  })

  const periodStart = lastReleased?.periodEnd ?? session.openedAt
  const periodEnd = new Date()

  const activity = await gatherActivity({
    userId: user.id,
    subjectId: user.subjectId,
    caseProfileId: profile.id,
    periodStart,
    periodEnd,
  })

  const snapshot: SessionNoteCaseSnapshot = {
    riskLevel: profile.riskLevel,
    crisisClassification: profile.crisisClassification,
    activePathway: profile.activePathway,
    pathwayDay: profile.pathwayDay,
    escalationStatus: profile.escalationStatus,
    assessmentData: profile.assessmentData,
  }

  const body = formatSessionNote({
    periodStart,
    periodEnd,
    snapshot,
    activity,
    memberNote: input.memberNote?.slice(0, MEMBER_NOTE_MAX) ?? null,
  })

  const note = await prisma.counselorSessionNote.create({
    data: {
      subjectId: user.subjectId,
      counselingSessionId: session.id,
      periodStart,
      periodEnd,
      encryptedBody: encryptToBytes(body),
      keyVersion: PHI_KEY_VERSION,
      riskLevel: (profile.riskLevel ?? 'unassessed').slice(0, 16),
      generatorVersion: SESSION_NOTE_GENERATOR_VERSION,
    },
    select: { id: true },
  })

  return { ok: true, noteId: note.id, periodStart, periodEnd }
}

/**
 * Counts what happened in the window.
 *
 * Counts only -- never content. The point of a count here is that a counselor
 * can see engagement and risk volume without the platform deciding to forward
 * any particular sentence; what tripped a safety rule stays in its own sealed
 * ledger where a reveal is a logged act, not a column in a summary.
 */
async function gatherActivity(args: {
  userId: string
  subjectId: string
  caseProfileId: string
  periodStart: Date
  periodEnd: Date
}): Promise<SessionNotePeriodActivity> {
  const window = { gte: args.periodStart, lte: args.periodEnd }

  const [memberMessageCount, assignmentsCompleted, assignmentsSkipped, escalationsRaised] =
    await Promise.all([
      prisma.aiChatMessage.count({
        where: {
          role: 'user',
          createdAt: window,
          // Scoped to the member's own personal-support threads. A coach's
          // workbench thread is not their marriage.
          conversation: { userId: args.userId, contextClass: 'PERSONAL_SUPPORT' },
        },
      }),
      prisma.planDay.count({
        where: { completedAt: window, plan: { caseProfileId: args.caseProfileId } },
      }),
      prisma.planDay.count({
        where: { skippedAt: window, plan: { caseProfileId: args.caseProfileId } },
      }),
      prisma.safetyEvent.count({
        where: { subjectId: args.subjectId, createdAt: window },
      }),
    ])

  return { memberMessageCount, assignmentsCompleted, assignmentsSkipped, escalationsRaised }
}

export type MemberActionResult =
  | { ok: true }
  | { ok: false; reason: 'not_found' | 'not_yours' | 'illegal_transition' | 'session_not_active' }

/**
 * The member releases a draft to the counselor holding the engagement.
 *
 * Re-checks that the engagement is still active. A note released into a closed
 * engagement would be a disclosure to a counselor whose consent to treat has
 * already ended.
 */
export async function releaseNote(input: {
  noteId: string
  actingUserId: string
}): Promise<MemberActionResult> {
  const guard = await memberGuard(input)
  if (!guard.ok) return guard

  if (!canTransition(guard.note.status, 'MEMBER_RELEASE')) {
    return { ok: false, reason: 'illegal_transition' }
  }
  if (guard.note.session.status !== 'ACTIVE') {
    return { ok: false, reason: 'session_not_active' }
  }

  await prisma.counselorSessionNote.update({
    where: { id: guard.note.id },
    data: { status: 'RELEASED', releasedAt: new Date() },
  })

  await notifyCounselor(
    guard.note.session.counselorId,
    'A client released a between-sessions note',
    'A client has shared a summary of their activity since your last session. It is available on their case.'
  )
  return { ok: true }
}

/**
 * The member withdraws a released note. The counselor loses access on their
 * next read, because access is derived from status rather than granted.
 *
 * The row is retained. Deleting it would destroy the record that a disclosure
 * happened at all, which is the member's own evidence as much as ours, and the
 * read log that accounts for who saw it would be left pointing at nothing.
 */
export async function revokeNote(input: {
  noteId: string
  actingUserId: string
}): Promise<MemberActionResult> {
  const guard = await memberGuard(input)
  if (!guard.ok) return guard

  if (!canTransition(guard.note.status, 'MEMBER_REVOKE')) {
    return { ok: false, reason: 'illegal_transition' }
  }

  await prisma.counselorSessionNote.update({
    where: { id: guard.note.id },
    data: { status: 'REVOKED', revokedAt: new Date() },
  })
  return { ok: true }
}

type MemberGuard =
  | {
      ok: true
      note: {
        id: string
        status: 'DRAFT' | 'RELEASED' | 'REVOKED'
        session: { status: string; counselorId: string | null }
      }
    }
  | { ok: false; reason: 'not_found' | 'not_yours' }

/** Resolves a note the acting user is the subject of, or says why not. */
async function memberGuard(input: {
  noteId: string
  actingUserId: string
}): Promise<MemberGuard> {
  const note = await prisma.counselorSessionNote.findUnique({
    where: { id: input.noteId },
    select: {
      id: true,
      status: true,
      subjectId: true,
      session: { select: { status: true, counselorId: true } },
    },
  })
  if (!note) return { ok: false, reason: 'not_found' }

  const user = await prisma.user.findUnique({
    where: { id: input.actingUserId },
    select: { subjectId: true },
  })
  if (!user?.subjectId || user.subjectId !== note.subjectId) {
    return { ok: false, reason: 'not_yours' }
  }
  return { ok: true, note }
}

export interface MemberNoteSummary {
  id: string
  status: 'DRAFT' | 'RELEASED' | 'REVOKED'
  periodStart: Date
  periodEnd: Date
  riskLevel: string
  releasedAt: Date | null
  revokedAt: Date | null
  /** How many times the counselor has opened it. The member's own receipt. */
  readCount: number
  createdAt: Date
}

/**
 * The member's own notes for one engagement, newest first.
 *
 * Carries the read count, because a member who shared clinical content about
 * herself is entitled to know whether it was actually opened.
 */
export async function listForMember(input: {
  actingUserId: string
  counselingSessionId: string
}): Promise<MemberNoteSummary[]> {
  const user = await prisma.user.findUnique({
    where: { id: input.actingUserId },
    select: { subjectId: true },
  })
  if (!user?.subjectId) return []

  const rows = await prisma.counselorSessionNote.findMany({
    where: { counselingSessionId: input.counselingSessionId, subjectId: user.subjectId },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      status: true,
      periodStart: true,
      periodEnd: true,
      riskLevel: true,
      releasedAt: true,
      revokedAt: true,
      createdAt: true,
      _count: { select: { reads: true } },
    },
  })

  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    periodStart: r.periodStart,
    periodEnd: r.periodEnd,
    riskLevel: r.riskLevel,
    releasedAt: r.releasedAt,
    revokedAt: r.revokedAt,
    readCount: r._count.reads,
    createdAt: r.createdAt,
  }))
}

export interface CounselorNoteSummary {
  id: string
  counselingSessionId: string
  periodStart: Date
  periodEnd: Date
  riskLevel: string
  releasedAt: Date | null
}

/**
 * Released notes across the engagements this counselor currently holds.
 *
 * Metadata only: no body, so listing a queue never decrypts and never logs a
 * read. The read log must mean "somebody opened this note", not "somebody
 * loaded a page that happened to mention it".
 */
export async function listForCounselor(counselorId: string): Promise<CounselorNoteSummary[]> {
  const rows = await prisma.counselorSessionNote.findMany({
    where: { status: 'RELEASED', session: { counselorId } },
    orderBy: { releasedAt: 'desc' },
    select: {
      id: true,
      counselingSessionId: true,
      periodStart: true,
      periodEnd: true,
      riskLevel: true,
      releasedAt: true,
    },
  })
  return rows
}

export type CounselorReadResult =
  | { ok: true; body: string; periodStart: Date; periodEnd: Date; generatorVersion: string }
  | { ok: false; reason: 'not_found' | 'not_your_case' | 'not_released' }

/**
 * The counselor opens a released note. Decrypts, and records the read.
 *
 * The read row is written before the body is returned, and deliberately not in
 * a try/catch: if the log cannot be written the read does not happen. An
 * unlogged disclosure of a member's clinical content is worse than a counselor
 * seeing an error and retrying.
 */
export async function readForCounselor(input: {
  noteId: string
  counselorId: string
}): Promise<CounselorReadResult> {
  const note = await prisma.counselorSessionNote.findUnique({
    where: { id: input.noteId },
    select: {
      id: true,
      status: true,
      periodStart: true,
      periodEnd: true,
      generatorVersion: true,
      encryptedBody: true,
      session: { select: { counselorId: true } },
    },
  })
  if (!note) return { ok: false, reason: 'not_found' }
  if (note.session.counselorId !== input.counselorId) {
    return { ok: false, reason: 'not_your_case' }
  }
  // Checked on every read rather than at release, which is what makes the
  // member's withdrawal effective immediately.
  if (!isVisibleToCounselor(note.status)) return { ok: false, reason: 'not_released' }

  await prisma.counselorSessionNoteRead.create({
    data: { noteId: note.id, counselorId: input.counselorId },
  })

  return {
    ok: true,
    body: decryptFromBytes(note.encryptedBody),
    periodStart: note.periodStart,
    periodEnd: note.periodEnd,
    generatorVersion: note.generatorVersion,
  }
}

/**
 * Tells a counselor a note is waiting.
 *
 * Best-effort: a failed notification must not roll back a release the member
 * already performed. Unlike the handoff notice to a client, this one carries no
 * restriction to in-app delivery -- the recipient is a professional whose
 * caseload is not a disclosure about them.
 */
async function notifyCounselor(
  counselorId: string | null,
  title: string,
  message: string
): Promise<void> {
  if (!counselorId) return
  try {
    const counselor = await prisma.counselor.findUnique({
      where: { id: counselorId },
      select: { userId: true },
    })
    if (!counselor?.userId) return
    await notify({
      userId: counselor.userId,
      // The counselor's own caseload bucket, not `support`, which is where a
      // member receives replies about their own tickets.
      category: 'bookings',
      severity: 'INFO',
      title,
      message,
      link: '/coach/provider-dashboard/bookings',
    })
  } catch (err) {
    console.error('[session-notes] counselor notification failed', err)
  }
}

import { type ReviewPriority, type ReviewStatus } from '@prisma/client'
import { prismaElevated } from '@/lib/db-elevated'

/**
 * What the staff-facing readers of the review queue are allowed to see.
 *
 * CovenantCaseProfile.subjectId exists, in the schema's own words, so that the
 * clinical content of a case can be exported or reviewed without carrying
 * identity. Three readers defeated that by joining User onto the case, so a
 * name and an email arrived in the same object as riskLevel,
 * crisisClassification, assessmentData and knownFacts.
 *
 * None of those readers were public -- all three are behind a STAFF/ADMIN
 * check -- so this was never a leak to the internet. What the join cost is the
 * pseudonymisation the schema was designed around: one compromised staff
 * session then yielded identified clinical content instead of pseudonymous
 * clinical content, and a queue that does not need the name paid that price
 * for nothing.
 *
 * So the queries live here, in one place, with an explicit `select` and no
 * relation to User on any path. Two rules hold the line and both are tested:
 *
 *  - never `include`, and never a bare spread of a Prisma row into the result.
 *    A spread is how identity comes back silently, because nothing in the code
 *    would name it;
 *  - map every field by hand, so adding one to the result is a decision
 *    somebody makes rather than a consequence of a schema change.
 *
 * Identity is not gone from the product, only from the list. Where staff
 * genuinely need to address a person -- a phone call, a safeguarding referral
 * -- that is an audited reveal keyed on subjectRef, which is the next task.
 */

/**
 * Whether subjectRef names a person or merely a row.
 *
 * SUBJECT is the pseudonym mirrored from the User record: stable, and the same
 * value on every case belonging to that member. ROW is the fallback below, and
 * it identifies one request only -- two ROW refs say nothing about whether
 * they are the same member. A reviewer who could not tell the two apart would
 * read a member with two open requests as two members.
 */
export type SubjectRefKind = 'SUBJECT' | 'ROW'

/** Where a member is in the 7-day plan. Case context, and nothing personal. */
export interface QueuePlanProgress {
  pathway: string
  completedDays: number
  totalDays: number
}

export interface QueueRow {
  id: string
  subjectRef: string
  subjectRefKind: SubjectRefKind
  priority: ReviewPriority
  status: ReviewStatus
  dueAt: Date
  createdAt: Date
  /** Null while it waits; set when a reviewer took it. */
  claimedAt: Date | null
  /**
   * The staff account holding the claim, or null while nobody does.
   *
   * This is a member of STAFF, not a member of the church, and the distinction
   * is the whole of why it is allowed here. What this module keeps out is the
   * *subject* of the case: no relation to User on any path, and never
   * `caseProfile.userId`. `reviewerId` is a scalar column on `human_reviews`
   * itself, selected directly rather than traversed to, and it names the person
   * reading the queue rather than the person the queue is about. Knowing which
   * pastor holds a case says nothing about whose marriage it is, so it cannot
   * become a route back to identity -- the reveal, keyed on subjectRef and
   * logged, is still the only one of those.
   *
   * Carried because without it the page cannot tell whose claim a CLAIMED row
   * is. completeReview refuses anybody but the holder, so an answer box offered
   * on every claimed row takes a reviewer's written clinical answer and hands
   * back a 409.
   */
  reviewerId: string | null
  riskLevel: string | null
  /**
   * The case as the queue describes it: the drafted clinical brief, or the
   * member's own note when no brief was drafted. `briefSource` says which, and
   * the two are never interchangeable.
   */
  brief: string
  briefSource: BriefSource
  plan: QueuePlanProgress | null
}

/**
 * Which of two different things the `brief` field is holding.
 *
 * BRIEF is our own drafted document. MEMBER_NOTE is `submittedSummary` -- the
 * free text the member's browser sent when she asked for a reviewer. One column
 * carried both, unlabelled, under a header that was honest for one of them and
 * wrong for the other, and a reviewer had no way to tell a clinical synthesis
 * from an unreviewed string somebody typed.
 *
 * The plan called for the literal "brief unavailable" in place of the note.
 * That gives the column one meaning, and takes the queue's purpose with it:
 * every row in the database today predates brief drafting, so every row would
 * describe its case as nothing at all, and a case that cannot be described
 * cannot be triaged. Labelling keeps one meaning per column and keeps the
 * content -- the page prints the label beside the text.
 */
export type BriefSource = 'BRIEF' | 'MEMBER_NOTE'

/**
 * The values `CovenantCaseProfile.escalationStatus` is allowed to hold.
 *
 * The column is `String?` and was written with whatever a client sent, but it
 * is read exactly: listEscalations below keys off `not: null`, and the provider
 * dashboard lists flagged cases with `escalationStatus: 'PENDING'`. "Resolved",
 * "resolved" and "done" therefore all mean the same thing to a person and
 * different things to those queries -- and each of them takes a flagged case
 * out of the dashboard, which is the one outcome nobody notices.
 *
 * Exported so the writer and the readers share one list. Null is legal too and
 * is deliberately not in here: it means the case was never escalated, which is
 * the absence of a status rather than one of them.
 */
export const ESCALATION_STATUSES = ['PENDING', 'RESOLVED'] as const

export interface EscalationRow {
  id: string
  subjectRef: string
  subjectRefKind: SubjectRefKind
  escalationStatus: string | null
  escalationReason: string | null
  riskLevel: string | null
  crisisClassification: string | null
  updatedAt: Date
}

/**
 * How a row is named to a reviewer.
 *
 * A profile written before the pseudonym was mirrored has no subjectId, and
 * those rows still have to be referable -- an unnamed row in a queue is a row
 * nobody can hand to a colleague or file a note against. The fallback is the
 * row's own id, which is already in the URL of the case file and identifies
 * nobody. The userId is deliberately not a fallback: it is the one value that
 * would quietly undo everything this module exists for, and it is the obvious
 * thing to reach for.
 */
function refFor(subjectId: string | null | undefined, rowId: string): {
  subjectRef: string
  subjectRefKind: SubjectRefKind
} {
  return subjectId
    ? { subjectRef: subjectId, subjectRefKind: 'SUBJECT' }
    : { subjectRef: rowId, subjectRefKind: 'ROW' }
}

function planProgress(
  plans: { pathway: string; days: { completedAt: Date | null }[] }[]
): QueuePlanProgress | null {
  const plan = plans[0]
  if (!plan) return null
  return {
    pathway: plan.pathway,
    completedDays: plan.days.filter((day) => day.completedAt !== null).length,
    totalDays: plan.days.length,
  }
}

/**
 * The review queue, worst first.
 *
 * Ordered by priority and then by deadline rather than by arrival. The
 * ReviewPriority enum is declared URGENT, HIGH, NORMAL, so ascending on the
 * column is ascending in danger, and the ordering matches the
 * (status, priority, dueAt) index on the table.
 */
export async function listQueue(filter: { status?: ReviewStatus }): Promise<QueueRow[]> {
  // human_reviews is not a Phase-1 RLS table; its nested caseProfile select
  // touches covenant_case_profiles (which is), and this listing is broader
  // than the covenant_case_profiles_staff_escalated policy (every queued
  // review, not only escalated cases) -- so this stays on the elevated
  // client deliberately rather than withRls. Already gated by `isStaff` at
  // every call site (e.g. the /staff review-queue routes).
  const rows = await prismaElevated.humanReview.findMany({
    where: filter.status ? { status: filter.status } : undefined,
    orderBy: [{ priority: 'asc' }, { dueAt: 'asc' }],
    select: {
      id: true,
      status: true,
      priority: true,
      dueAt: true,
      createdAt: true,
      claimedAt: true,
      // A staff id, and a scalar on this table. It is not a step towards the
      // member: `caseProfile` below still selects no relation to User at all.
      reviewerId: true,
      submittedSummary: true,
      briefText: true,
      caseProfile: {
        select: {
          subjectId: true,
          riskLevel: true,
          restorationPlans: {
            where: { status: 'ACTIVE' },
            take: 1,
            select: {
              pathway: true,
              days: { select: { completedAt: true } },
            },
          },
        },
      },
    },
  })

  return rows.map((row) => {
    // Requests made before the brief was drafted at request time have no
    // briefText, and a queue row that describes the case as nothing at all
    // cannot be triaged. What the member wrote is the case content either way;
    // the drafted brief already quotes it. The difference is carried in
    // briefSource rather than left for a reviewer to guess.
    //
    // Emptiness counts as absence, not as a brief. `??` alone would hand the
    // page a blank cell labelled as a clinical document, which reads as "this
    // case has nothing in it" rather than as "the brief did not get written".
    const drafted = row.briefText && row.briefText.trim() !== '' ? row.briefText : null

    return {
      id: row.id,
      ...refFor(row.caseProfile.subjectId, row.id),
      priority: row.priority,
      status: row.status,
      dueAt: row.dueAt,
      createdAt: row.createdAt,
      claimedAt: row.claimedAt,
      reviewerId: row.reviewerId,
      riskLevel: row.caseProfile.riskLevel,
      brief: drafted ?? row.submittedSummary,
      briefSource: drafted ? ('BRIEF' as const) : ('MEMBER_NOTE' as const),
      plan: planProgress(row.caseProfile.restorationPlans),
    }
  })
}

/**
 * Cases that escalated, which is a different list from the queue above.
 *
 * A profile can carry an escalationStatus without anyone having requested a
 * review, and a review can be queued on a profile that never escalated, so
 * folding this into listQueue would silently drop rows staff are working. It
 * lives here because it reads the same clinical columns and needs the same
 * guarantee about identity, not because it is the same query.
 */
export async function listEscalations(): Promise<EscalationRow[]> {
  // Matches the covenant_case_profiles_staff_escalated SELECT policy's
  // predicate exactly, but this function takes no caller identity today
  // (every call site already gates on `isStaff`/STAFF_ROLES before calling
  // it) -- threading a staffUserId/role through here is deferred rather than
  // risked in this pass, so it stays on the elevated client, deliberately
  // and documented, per Slice 7's PR notes.
  const rows = await prismaElevated.covenantCaseProfile.findMany({
    where: { escalationStatus: { not: null } },
    orderBy: { updatedAt: 'desc' },
    select: {
      id: true,
      subjectId: true,
      escalationStatus: true,
      escalationReason: true,
      riskLevel: true,
      crisisClassification: true,
      updatedAt: true,
    },
  })

  return rows.map((row) => ({
    id: row.id,
    ...refFor(row.subjectId, row.id),
    escalationStatus: row.escalationStatus,
    escalationReason: row.escalationReason,
    riskLevel: row.riskLevel,
    crisisClassification: row.crisisClassification,
    updatedAt: row.updatedAt,
  }))
}

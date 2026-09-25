import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { withRls } from '@/lib/rls'
import { authOptions } from '@/lib/auth'
import { ESCALATION_STATUSES, listEscalations } from '@/lib/reviews/queue'
import { STAFF_ROLES } from '@/lib/reviews/transition-response'

function isStaff(session: unknown): boolean {
  const role = (session as { user?: { role?: string } } | null)?.user?.role
  return Boolean(session) && STAFF_ROLES.includes(role ?? '')
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions)
    if (!isStaff(session)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Was a join onto User for a name and an email, returned beside riskLevel
    // and crisisClassification. Nothing reads the name, and carrying it undid
    // the pseudonymisation CovenantCaseProfile.subjectId exists to provide.
    const escalations = await listEscalations()

    return NextResponse.json(escalations)
  } catch (error) {
    console.error('[escalations] GET error:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

/**
 * Marking a flagged case handled.
 *
 * This wrote whatever string the body carried into
 * `CovenantCaseProfile.escalationStatus`. The column is free text, but nothing
 * reads it freely: listEscalations keys off `not: null` and the provider
 * dashboard lists flagged cases with an exact `'PENDING'`. So one staff member
 * writing "Resolved" and another writing "resolved" produced two states that
 * look identical in a list and behave differently in every query -- and either
 * spelling drops a case the safety layer flagged out of the dashboard, which is
 * the failure nobody is in a position to notice.
 *
 * Kept rather than deleted, which was the alternative the plan offered. The
 * claim and complete routes added in this task move `HumanReview`, a different
 * row on a different axis: a profile can be escalated with no review requested,
 * and a review can be queued against a profile that never escalated. Deleting
 * this would have left `escalationStatus` with no writer anywhere in the
 * application, so a flagged case could never be marked handled again.
 */
const PatchSchema = z.object({
  caseProfileId: z.string().trim().min(1),
  /**
   * One of the two known states, and null is not one of them.
   *
   * An earlier draft of this schema was `.nullable()`, reasoning that clearing
   * the flag is a real action and should stay expressible. It was not
   * expressible before, nothing in the application asks for it, and it is
   * strictly more destructive than the misspelling this endpoint was fixed to
   * prevent. A bad spelling still leaves `escalationStatus` non-null, so the
   * case survives in listEscalations, which keys off `not: null`. Null removes
   * it from all three readers at once -- that list, the provider dashboard's
   * exact 'PENDING' filter, and the mission-critical metrics -- with no audit
   * row and no way back, because nothing in the application ever writes
   * 'PENDING' into this column again. A case the safety layer flagged URGENT
   * would vanish permanently and silently, which is the precise failure the
   * enum was added to prevent.
   */
  status: z.enum(ESCALATION_STATUSES),
})

export async function PATCH(req: Request) {
  try {
    const session = await getServerSession(authOptions)
    if (!isStaff(session)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const parsed = PatchSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: `An escalation is set to one of ${ESCALATION_STATUSES.join(', ')}.`,
        },
        { status: 400 }
      )
    }

    // Matches the covenant_case_profiles_staff_escalated_update RLS policy
    // (Slice 7): STAFF/ADMIN/SUPER_ADMIN may update a case only while its
    // escalationStatus is already non-null, same as this route's own reason
    // for the enum -- so a bug here fails closed at the DB layer too.
    const staffUserId = (session as { user?: { id?: string } } | null)?.user?.id ?? ''
    const staffRole = (session as { user?: { role?: string } } | null)?.user?.role ?? ''
    const updated = await withRls(staffUserId, staffRole, (tx) =>
      tx.covenantCaseProfile.update({
        where: { id: parsed.data.caseProfileId },
        data: { escalationStatus: parsed.data.status },
        // The row carries riskLevel, crisisClassification, assessmentData,
        // knownFacts and the member's userId. This request set one flag, and
        // returning the whole profile handed a clinical record back as a side
        // effect -- the same spread src/lib/reviews/queue.ts exists to forbid.
        select: { id: true, escalationStatus: true },
      })
    )

    return NextResponse.json({ id: updated.id, escalationStatus: updated.escalationStatus })
  } catch (error) {
    // Prisma raises P2025 when an update matches no row. Answered as a 500, a
    // staff member working from a stale list would be told the server is broken
    // rather than that the case they named is gone.
    if ((error as { code?: string })?.code === 'P2025') {
      return NextResponse.json({ error: 'No such case profile' }, { status: 404 })
    }
    console.error('[escalations] PATCH error:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

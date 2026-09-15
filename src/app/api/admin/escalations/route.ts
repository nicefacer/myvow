import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { ESCALATION_STATUSES, listEscalations } from '@/lib/reviews/queue'

const STAFF_ROLES = ['STAFF', 'ADMIN', 'SUPER_ADMIN']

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
 * Marking a flagged case handled, or clearing the flag.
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
  // Nullable and not optional. Clearing the flag is a real action and has to be
  // expressible, but it has to be asked for: a missing key would otherwise
  // erase a case's escalation as a side effect of a malformed request.
  status: z.enum(ESCALATION_STATUSES).nullable(),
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
          error: `An escalation is set to one of ${ESCALATION_STATUSES.join(', ')}, or to null to clear it.`,
        },
        { status: 400 }
      )
    }

    const updated = await prisma.covenantCaseProfile.update({
      where: { id: parsed.data.caseProfileId },
      data: { escalationStatus: parsed.data.status },
      // The row carries riskLevel, crisisClassification, assessmentData,
      // knownFacts and the member's userId. This request set one flag, and
      // returning the whole profile handed a clinical record back as a side
      // effect -- the same spread src/lib/reviews/queue.ts exists to forbid.
      select: { id: true, escalationStatus: true },
    })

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

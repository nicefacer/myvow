import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { ReviewStatus } from '@prisma/client'
import { listQueue } from '@/lib/reviews/queue'
import { STAFF_ROLES } from '@/lib/reviews/transition-response'

export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)
    if (!session || !STAFF_ROLES.includes((session.user as { role?: string })?.role ?? '')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Rejected rather than ignored: a caller that asked for the pending cases
    // and silently received every case, answered and cancelled alike, would
    // believe it was looking at the outstanding work.
    //
    // `hasOwn`, not `in`. `in` walks the prototype chain, so `?status=toString`
    // -- and `constructor`, and `valueOf` -- passed this check, went into the
    // Prisma `where` as an enum value that does not exist, and came back as a
    // validation throw caught below: a 500 on what is a plainly malformed
    // request, and a line in the log for every crawler that guesses one.
    const requested = req.nextUrl.searchParams.get('status')
    if (requested !== null && !Object.hasOwn(ReviewStatus, requested)) {
      return NextResponse.json({ error: 'Unknown review status' }, { status: 400 })
    }

    // Was a join onto User through caseProfile, putting a name and an email in
    // the same object as the case's risk assessment. The queue is worked on the
    // pseudonym; naming the member is the audited reveal, not a list column.
    const reviews = await listQueue({
      status: (requested as ReviewStatus | null) ?? undefined,
    })

    return NextResponse.json(reviews)
  } catch (error) {
    console.error('[reviews] GET error:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

/**
 * This file used to carry a POST that completed a case by id from the body.
 *
 * It was removed rather than repaired, and the reason is that it could not be
 * repaired into anything different from
 * POST /api/admin/reviews/[reviewId]/complete. Three things were wrong with it
 * and the third is fatal:
 *
 *  - it stamped `claimedAt` on every completion, so once claiming existed a
 *    case taken on Monday and answered on Friday would record Friday as the
 *    moment it was claimed;
 *  - it reassigned `reviewerId` to whoever posted, so the record of who
 *    actually held a member's case was overwritten by whoever closed it;
 *  - and it completed from any state, including COMPLETED. Answering an
 *    already-answered case simply replaced the answer, and the database could
 *    not object: a completed row already carries a reviewer and both
 *    timestamps, so the CHECK sees a perfectly legal row.
 *
 * Fixing all three means reading the current state, refusing anything that is
 * not CLAIMED, and writing under a guarded `where` -- which is the route that
 * now exists. A second endpoint doing the same job is the "ungated twin"
 * problem that the two creation paths had, so there is one of each again.
 */

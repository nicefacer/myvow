import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { CourseBuilderError } from '@/lib/course-builder/errors'
import { REJECTION_REASON_MAX } from '@/lib/money/authorise'
import { INITIATION_REASON_MIN, adminInitiatedPayout } from '@/lib/money/below-floor'
import { checkQueuedPayout } from '@/lib/money/verification'

// The reason is stored in the ledger's note column (300 characters), so the
// contract matches the storage. The library checks the same limits, so a direct
// caller cannot lose data either.
const bodySchema = z.object({
  sellerUserId: z.string().min(1),
  reason: z.string().trim().min(INITIATION_REASON_MIN).max(REJECTION_REASON_MAX),
})

/**
 * A named administrator queues a seller's whole available balance for payout,
 * below the withdrawal minimum and outside the weekly window (account closure,
 * or help for a seller who cannot reach their own money). The payout is
 * REQUESTED: it still needs a named administrator's authorisation before the
 * Friday run can pay it. The initiating user comes from the session, never the
 * request body.
 *
 * The automatic Stripe check runs here, right after the claim commits, so the
 * administrator who authorises it is approving a figure the system has already
 * checked (decision D4 step 2). Best-effort, as on the seller's own request
 * path: the balance is claimed by then, so a Stripe outage leaves the payout
 * REQUESTED with its reason recorded for the hourly retry sweep, and the
 * initiating administrator is still told the payout was queued.
 */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: `A payout needs a seller and a reason of ${INITIATION_REASON_MIN} to ${REJECTION_REASON_MAX} characters.` },
      { status: 400 }
    )
  }

  try {
    const { payoutId } = await adminInitiatedPayout({
      sellerUserId: parsed.data.sellerUserId,
      adminUserId: user.id,
      reason: parsed.data.reason,
    })
    await checkQueuedPayout(payoutId)
    return NextResponse.json({ ok: true, payoutId })
  } catch (err) {
    if (err instanceof CourseBuilderError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error(`[money] initiating a payout for seller ${parsed.data.sellerUserId} failed`, err)
    return NextResponse.json({ error: 'Could not initiate this payout.' }, { status: 500 })
  }
}

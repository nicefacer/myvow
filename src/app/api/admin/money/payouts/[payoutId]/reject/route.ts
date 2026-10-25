import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { CourseBuilderError } from '@/lib/course-builder/errors'
import { rejectPayout, REJECTION_REASON_MAX } from '@/lib/money/authorise'

const bodySchema = z.object({
  reason: z.string().min(10).max(REJECTION_REASON_MAX),
})

/**
 * A named administrator rejects a payout that is awaiting a decision; the money
 * goes back to the seller balance as a WITHDRAWAL_RETURN ledger entry.
 */
export async function POST(req: Request, { params }: { params: Promise<{ payoutId: string }> }) {
  const { payoutId } = await params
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
    return NextResponse.json({ error: `A rejection needs a reason of 10 to ${REJECTION_REASON_MAX} characters.` }, { status: 400 })
  }

  try {
    await rejectPayout(payoutId, user.id, parsed.data.reason)
    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof CourseBuilderError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error(`[money] rejecting payout ${payoutId} failed`, err)
    return NextResponse.json({ error: 'Could not reject this payout.' }, { status: 500 })
  }
}

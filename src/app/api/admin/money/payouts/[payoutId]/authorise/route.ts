import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { CourseBuilderError } from '@/lib/course-builder/errors'
import { authorisePayout } from '@/lib/money/authorise'

/**
 * A named administrator authorises a payout the system has already verified
 * with Stripe. The acting user comes from the session, never the request body,
 * and may not be the seller (authorisePayout refuses that).
 */
export async function POST(_req: Request, { params }: { params: Promise<{ payoutId: string }> }) {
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

  try {
    await authorisePayout(payoutId, user.id)
    return NextResponse.json({ ok: true })
  } catch (err) {
    if (err instanceof CourseBuilderError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error(`[money] authorising payout ${payoutId} failed`, err)
    return NextResponse.json({ error: 'Could not authorise this payout.' }, { status: 500 })
  }
}

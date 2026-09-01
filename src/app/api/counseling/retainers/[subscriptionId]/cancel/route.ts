import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { cancelRetainer } from '@/lib/pricing/retainer-ledger'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

/**
 * Click-to-cancel.
 *
 * ROSCA requires cancellation to be at least as simple as signing up. This is
 * one POST with no body, no retention offer, no confirmation chain and no
 * reason field. Do not add one.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ subscriptionId: string }> }
) {
  const { subscriptionId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const sub = await prisma.retainerSubscription.findUnique({
    where: { id: subscriptionId },
    select: { id: true, subjectId: true },
  })
  if (!sub) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId || user.subjectId !== sub.subjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
    const { cancelEffectiveAt } = await cancelRetainer({
      subscriptionId,
      gateway: stripeGateway,
    })
    return NextResponse.json({ ok: true, cancelEffectiveAt })
  } catch (err) {
    console.error('[retainer] cancel failed', err)
    return NextResponse.json({ error: 'Could not cancel this arrangement.' }, { status: 500 })
  }
}

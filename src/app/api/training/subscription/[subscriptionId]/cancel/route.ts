import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { cancelTrainingSubscription } from '@/lib/training/subscription'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

/**
 * Click-to-cancel. One POST, no body, no retention offer, no reason field.
 * ROSCA requires cancellation to be at least as easy as signing up.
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

  const sub = await prisma.trainingSubscription.findUnique({
    where: { id: subscriptionId },
    select: { id: true, counselor: { select: { userId: true } } },
  })
  if (!sub) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!user || user.id !== sub.counselor.userId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
    const { cancelEffectiveAt } = await cancelTrainingSubscription({
      subscriptionId,
      gateway: stripeGateway,
    })
    return NextResponse.json({ ok: true, cancelEffectiveAt })
  } catch (err) {
    console.error('[training] cancel failed', err)
    return NextResponse.json({ error: 'Could not cancel this subscription.' }, { status: 500 })
  }
}

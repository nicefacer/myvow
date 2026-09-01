import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { refundUnusedSessions } from '@/lib/pricing/package-ledger'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

/**
 * Refunds the sessions a client has not used.
 *
 * Available to the purchasing client themselves, at any time, with no expiry:
 * money held for counseling that never happened is not ours to keep.
 */
export async function POST(req: Request, { params }: { params: Promise<{ purchaseId: string }> }) {
  const { purchaseId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const purchase = await prisma.packagePurchase.findUnique({
    where: { id: purchaseId },
    select: { id: true, subjectId: true },
  })
  if (!purchase) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId || user.subjectId !== purchase.subjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  try {
    const result = await refundUnusedSessions({ purchaseId, gateway: stripeGateway })
    if (result.refundedSessions === 0) {
      return NextResponse.json(
        { error: 'There are no unused sessions left on this package.' },
        { status: 409 }
      )
    }
    return NextResponse.json(result)
  } catch (err) {
    console.error('[package] refund failed', err)
    return NextResponse.json({ error: 'Could not process this refund.' }, { status: 500 })
  }
}

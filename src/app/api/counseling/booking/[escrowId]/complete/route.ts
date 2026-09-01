import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { markClientComplete, markCounselorComplete, releaseEscrow } from '@/lib/escrow/ledger'
import { shouldAutoRelease, type EscrowStatusName } from '@/lib/escrow/state'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'

const bodySchema = z.object({
  role: z.enum(['CLIENT', 'COUNSELOR']),
  rating: z.number().int().min(1).max(5).optional(),
  feedback: z.string().max(2000).optional(),
})

export async function POST(req: Request, { params }: { params: Promise<{ escrowId: string }> }) {
  const { escrowId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  const escrow = await prisma.escrowTransaction.findUnique({
    where: { id: escrowId },
    select: {
      id: true,
      status: true,
      subjectId: true,
      counselor: { select: { userId: true, providerType: true } },
    },
  })
  if (!escrow) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, subjectId: true },
  })

  // Authorisation is by party, not by the role name in the body.
  if (parsed.data.role === 'CLIENT' && user?.subjectId !== escrow.subjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  if (parsed.data.role === 'COUNSELOR' && user?.id !== escrow.counselor.userId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  if (parsed.data.role === 'COUNSELOR') {
    await markCounselorComplete(escrowId)
  } else {
    await markClientComplete(escrowId)

    // Feedback is prompted but never blocks release. A review extracted as the
    // price of finishing is a bad review, and blocking money on it hands
    // someone leverage nobody should have.
    if (parsed.data.rating) {
      const isPastoral = escrow.counselor.providerType === 'PASTORAL_COACH'
      await prisma.sessionFeedback.upsert({
        where: { escrowId },
        create: {
          escrowId,
          providerTypeAtFeedback: escrow.counselor.providerType,
          rating: parsed.data.rating,
          encryptedBody: parsed.data.feedback ? encryptToBytes(parsed.data.feedback) : null,
          keyVersion: PHI_KEY_VERSION,
          // Clinical feedback is never publishable: APA 5.05 and equivalents
          // bar soliciting testimonials from therapy clients.
          isPublishable: isPastoral,
        },
        update: {},
      })
    }
  }

  const fresh = await prisma.escrowTransaction.findUnique({
    where: { id: escrowId },
    select: {
      status: true,
      counselorCompletedAt: true,
      clientCompletedAt: true,
      autoReleaseAt: true,
    },
  })

  if (fresh && shouldAutoRelease({ ...fresh, status: fresh.status as EscrowStatusName }, new Date())) {
    try {
      await releaseEscrow({
        escrowId,
        action: 'BOTH_PARTIES_COMPLETE',
        actorClass: 'SYSTEM',
        gateway: stripeGateway,
      })
    } catch (err) {
      // Leave it HELD for the scheduled job to retry. Both parties have still
      // recorded completion, so the user's action succeeded.
      console.error('[complete] release failed, leaving held', escrowId, err)
    }
  }

  return NextResponse.json({ ok: true })
}

/**
 * POST /api/counseling/claims/[claimId]/decide -- the buyer answers the
 * seller's counter-offer, or withdraws the claim (plan task B2; decision D10).
 *
 * Body: { decision: 'accept' | 'reject' | 'withdraw' }.
 *
 *   accept    ends the claim at the seller's figure and queues it for the next
 *             Friday run. Nobody else is involved, which is the point.
 *   reject    sends it to a named human. No money moves.
 *   withdraw  drops the claim entirely; the session rejoins its ordinary
 *             release path.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { DisputeActionRefused, decideCounterOffer, withdrawClaim } from '@/lib/disputes/settle'

const bodySchema = z.object({ decision: z.enum(['accept', 'reject', 'withdraw']) })

export async function POST(req: Request, { params }: { params: Promise<{ claimId: string }> }) {
  const { claimId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Say whether you accept the offer, reject it, or withdraw the claim.' }, { status: 400 })
  }

  try {
    const result =
      parsed.data.decision === 'withdraw'
        ? await withdrawClaim({ claimId, actorUserId: user.id })
        : await decideCounterOffer({ claimId, actorUserId: user.id, accept: parsed.data.decision === 'accept' })
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    if (error instanceof DisputeActionRefused) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    }
    console.error('[disputes] a buyer decision failed', error)
    return NextResponse.json({ error: 'Could not record your decision.' }, { status: 500 })
  }
}

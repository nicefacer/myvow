/**
 * POST /api/counselor/disputes/[claimId]/reply -- the seller answers a claim.
 *
 * Their income is at stake, so they answer before anything is summarised or
 * decided; if their 48 hours elapse in silence the claim escalates to a
 * reviewer and awards nobody the money.
 *
 * The rules live in src/lib/disputes/settle.ts (plan task B2), so this route
 * is now a thin door onto respondToClaim. That is what lets a reply carry an
 * OFFER as well as an account of the work: before, a seller could only write
 * text and wait, and every claim ended on somebody's desk at MyVow.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { DisputeActionRefused, respondToClaim } from '@/lib/disputes/settle'

const bodySchema = z.object({
  reply: z.string().min(20).max(4000),
  /** Omitted means "I accept the figure the buyer asked for". */
  counterOfferBps: z.number().int().min(0).max(10000).optional(),
})

export async function POST(req: Request, { params }: { params: Promise<{ claimId: string }> }) {
  const { claimId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please describe what happened, in at least a couple of sentences.' },
      { status: 400 }
    )
  }

  try {
    const result = await respondToClaim({
      claimId,
      actorUserId: user.id,
      statement: parsed.data.reply,
      counterOfferBps: parsed.data.counterOfferBps,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    if (error instanceof DisputeActionRefused) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    }
    if (error instanceof Error && error.name === 'RefundOutsideBandError') {
      return NextResponse.json({ error: error.message, code: 'OUTSIDE_BAND' }, { status: 422 })
    }
    console.error('[disputes] a seller reply failed', error)
    return NextResponse.json({ error: 'Could not record your answer.' }, { status: 500 })
  }
}

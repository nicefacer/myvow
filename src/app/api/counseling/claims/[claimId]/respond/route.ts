/**
 * POST /api/counseling/claims/[claimId]/respond -- the seller answers a claim
 * (plan task B2; decision D10).
 *
 * Body: { statement, counterOfferBps? }. With a figure it is a counter-offer
 * and the buyer gets 48 hours to answer it; without one it accepts what the
 * buyer asked for and ends the claim there, with no staff involvement at all.
 *
 * The library decides everything that matters -- who may act, what figures are
 * allowed, what the settlement does -- so this route only establishes who is
 * calling and turns a refusal into its own status.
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
  statement: z.string().min(20).max(4000),
  /**
   * Basis points of the price to refund. Validated against the policy band in
   * the library, which is where the band lives; this only checks it is a whole
   * percentage of something.
   */
  counterOfferBps: z.number().int().min(0).max(10000).optional(),
})

export async function POST(req: Request, { params }: { params: Promise<{ claimId: string }> }) {
  const { claimId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Say what happened in your own words, and give a percentage if you are making an offer.' },
      { status: 400 }
    )
  }

  try {
    const result = await respondToClaim({
      claimId,
      actorUserId: user.id,
      statement: parsed.data.statement,
      counterOfferBps: parsed.data.counterOfferBps,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    if (error instanceof DisputeActionRefused) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    }
    // A band refusal carries the policy in its message, which is exactly what
    // the seller needs to see to make an offer that can be accepted.
    if (error instanceof Error && error.name === 'RefundOutsideBandError') {
      return NextResponse.json({ error: error.message, code: 'OUTSIDE_BAND' }, { status: 422 })
    }
    console.error('[disputes] a seller response failed', error)
    return NextResponse.json({ error: 'Could not record your answer.' }, { status: 500 })
  }
}

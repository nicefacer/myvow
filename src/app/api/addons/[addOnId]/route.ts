/**
 * POST /api/addons/[addOnId] -- the seller answers an add-on request, or the
 * buyer accepts, declines or withdraws one (plan task C1).
 *
 * One route, because which move is legal follows from who is asking: the
 * seller answers (free, priced, or no), the buyer accepts free work, declines
 * it, or withdraws a request nobody has answered. The library refuses anything
 * that is not that person's move, and a request that is not theirs at all gets
 * the same answer as one that does not exist.
 *
 * A PRICED add-on is not accepted here. It is accepted by paying for it, down
 * the ordinary offer checkout, so that the agreement and the money are one act.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { AddOnRefused, answerAddOn, decideAddOn } from '@/lib/addons/addons'

const bodySchema = z.discriminatedUnion('move', [
  z.object({
    move: z.literal('answer'),
    decision: z.enum(['free', 'priced', 'decline']),
    reply: z.string().min(10).max(2000),
    priceCents: z.number().int().positive().max(100_000_00).optional(),
  }),
  z.object({
    move: z.literal('decide'),
    decision: z.enum(['accept', 'decline', 'withdraw']),
  }),
])

export async function POST(req: Request, { params }: { params: Promise<{ addOnId: string }> }) {
  const { addOnId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Say what you want to do with this request.' }, { status: 400 })
  }

  try {
    const result =
      parsed.data.move === 'answer'
        ? await answerAddOn({
            addOnId,
            sellerUserId: user.id,
            decision: parsed.data.decision,
            reply: parsed.data.reply,
            priceCents: parsed.data.priceCents,
          })
        : await decideAddOn({ addOnId, buyerUserId: user.id, decision: parsed.data.decision })
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    if (error instanceof AddOnRefused) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    }
    console.error('[addons] an add-on decision failed', error)
    return NextResponse.json({ error: 'Could not record that.' }, { status: 500 })
  }
}

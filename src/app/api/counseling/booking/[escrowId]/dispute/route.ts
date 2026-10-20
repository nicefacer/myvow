/**
 * POST /api/counseling/booking/[escrowId]/dispute -- a client raises a claim
 * on a session.
 *
 * The rules moved to src/lib/disputes/file.ts when the pipeline grew to cover
 * every surface (plan task B4): the band on the requested figure, the window,
 * one claim per purchase, the freeze, and the seller's 48 hours are all the
 * same wherever the purchase came from. This route is kept because the client
 * app calls it, and it is now a thin counseling-shaped door onto that
 * function.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { ClaimRefused, fileClaim } from '@/lib/disputes/file'

const bodySchema = z.object({
  claimType: z.enum(['SCOPE_FAILURE', 'QUALITY_SHORTFALL', 'MISREPRESENTATION']),
  requestedRefundBps: z.number().int(),
  statement: z.string().min(20).max(4000),
})

export async function POST(req: Request, { params }: { params: Promise<{ escrowId: string }> }) {
  const { escrowId } = await params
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
      { error: 'Tell us how much you are asking for and why, in at least a couple of sentences.' },
      { status: 400 }
    )
  }

  try {
    const result = await fileClaim({
      surface: 'ESCROW',
      surfaceId: escrowId,
      buyerUserId: user.id,
      claimType: parsed.data.claimType,
      requestedRefundBps: parsed.data.requestedRefundBps,
      statement: parsed.data.statement,
    })
    return NextResponse.json({ ok: true, ...result }, { status: 201 })
  } catch (error) {
    if (error instanceof ClaimRefused) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    }
    // A band refusal carries the policy in its message, which is what the
    // client needs in order to ask for a figure that can actually be settled.
    if (error instanceof Error && error.name === 'RefundOutsideBandError') {
      return NextResponse.json({ error: error.message, code: 'OUTSIDE_BAND' }, { status: 400 })
    }
    if (error instanceof Error && /requestedRefundBps|misrepresentation/i.test(error.message)) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    console.error('[disputes] a claim could not be filed', error)
    return NextResponse.json({ error: 'Could not raise that claim.' }, { status: 500 })
  }
}

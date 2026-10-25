/**
 * POST /api/claims -- a buyer raises a claim on any purchase (plan task B4;
 * decision D11).
 *
 * One door for all four surfaces, because the rules are the owner's and not
 * the surface's: the band bounds the ask, the money freezes on filing, the
 * seller has 48 hours, and nobody at MyVow is involved until the two of them
 * have tried. The counseling route still exists because the client app calls
 * it; it is the same function underneath.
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
  surface: z.enum(['ESCROW', 'SHOP_ITEM', 'COURSE_SALE', 'COACH_ORDER']),
  /** The purchase: an escrow, an order line, a course sale, a coach order. */
  id: z.string().trim().min(1).max(64),
  claimType: z.enum(['SCOPE_FAILURE', 'QUALITY_SHORTFALL', 'MISREPRESENTATION']),
  requestedRefundBps: z.number().int().min(0).max(10000),
  statement: z.string().min(20).max(4000),
})

export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Tell us which purchase, how much you are asking for, and what went wrong.' },
      { status: 400 }
    )
  }

  try {
    const result = await fileClaim({
      surface: parsed.data.surface,
      surfaceId: parsed.data.id,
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

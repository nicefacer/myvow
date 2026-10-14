/**
 * POST /api/coach/offers/[quoteId]/withdraw -- the coach takes back an offer
 * she sent, while it is still open.
 *
 * Scoped to her own counselor row: another coach's offer, a malformed id and
 * an offer that is no longer open are all the same 404, because the
 * repository's updateMany cannot tell them apart and the distinction is not
 * worth revealing whether an id exists.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { handle, HttpError, requireActor, limitWrites } from '@/lib/coach-storefront/http'
import { withdrawOffer } from '@/lib/coach-offers/offers'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ quoteId: string }> }

export async function POST(_req: Request, ctx: Ctx) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-offers', 20)
    const { quoteId } = await ctx.params

    // No payout check here: taking an offer back must always work.
    const profile = await prisma.coachProfile.findUnique({
      where: { userId: actor.userId },
      select: { counselorId: true },
    })
    if (!profile?.counselorId || !(await withdrawOffer(quoteId, profile.counselorId))) {
      throw new HttpError(404, 'Offer not found.')
    }
    return NextResponse.json({ status: 'WITHDRAWN' })
  })
}

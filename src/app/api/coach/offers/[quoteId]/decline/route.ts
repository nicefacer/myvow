/**
 * POST /api/coach/offers/[quoteId]/decline -- the buyer says no to an offer.
 *
 * Status codes: an offer that is not the caller's (or does not exist) is a
 * 404; one that IS theirs but is no longer open (already accepted, declined,
 * withdrawn, or expired) is a 409. The repository's updateMany cannot tell
 * those apart, so the route reads first -- the read only chooses the status
 * code; the updateMany is still what decides whether anything changed.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { handle, HttpError, requireActor, limitWrites } from '@/lib/coach-storefront/http'
import { declineOffer, offerForBuyer } from '@/lib/coach-offers/offers'
import { notify } from '@/lib/notifications/notify'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ quoteId: string }> }

export async function POST(_req: Request, ctx: Ctx) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-offers', 20)
    const { quoteId } = await ctx.params

    const buyer = await prisma.user.findUnique({ where: { id: actor.userId }, select: { subjectId: true } })
    if (!buyer?.subjectId) throw new HttpError(404, 'Offer not found.')

    const offer = await offerForBuyer(quoteId, buyer.subjectId)
    if (!offer) throw new HttpError(404, 'Offer not found.')
    if (!(await declineOffer(quoteId, buyer.subjectId))) {
      throw new HttpError(409, 'This offer is no longer open.')
    }

    // Best-effort: the decline is already recorded.
    try {
      const coach = await prisma.counselor.findUnique({ where: { id: offer.counselorId }, select: { userId: true } })
      if (coach?.userId) {
        await notify({
          userId: coach.userId,
          category: 'chat',
          title: 'An offer was declined',
          message: `Your offer "${offer.title}" was declined.`,
          link: offer.conversationId
            ? `/coach/provider-dashboard/messages?c=${offer.conversationId}`
            : '/coach/provider-dashboard/messages',
        })
      }
    } catch {
      console.warn('[coach-offers] coach notification failed')
    }
    return NextResponse.json({ status: 'DECLINED' })
  })
}

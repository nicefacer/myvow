/**
 * POST /api/refunds/digital -- a buyer refunds a digital purchase inside its
 * 7-hour window (plan task A3; decision D7, resolution R3).
 *
 * The one refund a buyer can give themselves, and the one that does not wait
 * for a Friday: inside the window nothing has cleared and no seller has been
 * paid, so making somebody wait nine days for a download they bought by
 * mistake only teaches them to call their bank instead. The policy decides it;
 * this route checks the session and hands the row to the library.
 *
 * Rate limited per user, because it moves money on a single click.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, HttpError, limitWrites, parseBody, requireActor } from '@/lib/course-builder/http'
import { DigitalRefundRefused, refundDigitalPurchase } from '@/lib/money/digital-refund'

export const dynamic = 'force-dynamic'

const bodySchema = z.object({
  surface: z.enum(['SHOP_ITEM', 'COURSE_SALE']),
  /** The order line, or the course sale. */
  id: z.string().trim().min(1).max(64),
})

export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    // Ten a minute: enough for somebody refunding a few things, far below what
    // a script would want.
    limitWrites(actor, 'digital-refund', 10)
    const body = await parseBody(req, bodySchema)

    try {
      const result = await refundDigitalPurchase({
        surface: body.surface,
        surfaceId: body.id,
        userId: actor.userId,
      })
      return NextResponse.json({
        ok: true,
        refundedCents: result.refundCents,
        retainedFeeCents: result.retainedFeeCents,
        alreadyRefunded: result.alreadyRefunded,
      })
    } catch (error) {
      // A refusal is an answer, with the reason the buyer needs to see: the
      // hour the window closed, or that their purchase is governed by the
      // earlier policy and a person will deal with it.
      if (error instanceof DigitalRefundRefused) {
        throw new HttpError(error.status, error.message)
      }
      throw error
    }
  })
}

/**
 * POST /api/coach/product-orders/[orderId] -- move an order along its
 * delivery (Slice 22c). The coach starts and delivers; the buyer accepts or
 * sends it back once.
 *
 * Whose move it is comes from the action, and the repository scopes each one
 * to its owner: another person's order is a 404, never a 403; the caller's own
 * order in the wrong state is a 409.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, HttpError, requireActor, limitWrites, parseBody } from '@/lib/coach-storefront/http'
import { buyerMove, coachMove, type MoveResult } from '@/lib/coach-products/orders'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ orderId: string }> }

const bodySchema = z.object({ action: z.enum(['start', 'deliver', 'accept', 'send_back']) })

const CONFLICT: Record<string, string> = {
  start: 'This order cannot be started now.',
  deliver: 'This order cannot be marked delivered now.',
  accept: 'This order is not waiting for your acceptance.',
  send_back: 'This delivery cannot be sent back. A delivery can be sent back once.',
}

export async function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-product-orders', 30)
    const { orderId } = await ctx.params
    const { action } = await parseBody(req, bodySchema)

    const result: MoveResult =
      action === 'start' || action === 'deliver'
        ? await coachMove(orderId, actor.userId, action)
        : await buyerMove(orderId, actor.userId, action)

    if (result === 'not_found') throw new HttpError(404, 'Order not found.')
    if (result === 'conflict') throw new HttpError(409, CONFLICT[action])
    return NextResponse.json({ ok: true })
  })
}

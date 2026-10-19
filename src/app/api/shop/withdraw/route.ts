/**
 * POST /api/shop/withdraw { amountCents? } -- ask to withdraw from the seller
 * balance (Slice 23c; a queued request since the money-safety core). Omitting
 * the amount requests everything available. Only inside the weekly withdrawal
 * window, never more than the available balance, one request at a time per
 * seller. The balance is claimed and the request queued REQUESTED; nothing is
 * paid here -- the weekly Friday run pays it after a Stripe check and a named
 * approval. Returns 201 with the queued request.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, HttpError, requireActor, limitWrites, parseBody } from '@/lib/coach-storefront/http'
import { canSellInShop } from '@/lib/shop/products'
import { requestWithdrawal } from '@/lib/money/requests'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    if (!canSellInShop(actor.role)) throw new HttpError(403, 'Your account cannot sell in the shop.')
    limitWrites(actor, 'shop-withdraw', 5)
    const { amountCents } = await parseBody(req, z.object({ amountCents: z.number().int().positive().max(100_000_000).nullish() }))
    const result = await requestWithdrawal(actor.userId, amountCents ?? null)
    return NextResponse.json(result, { status: 201 })
  })
}

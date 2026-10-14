/**
 * POST /api/shop/withdraw { amountCents? } -- withdraw from the seller
 * balance to the payout account (Slice 23c). Omitting the amount withdraws
 * everything available. Never more than the available balance; one
 * withdrawal at a time per seller.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, HttpError, requireActor, limitWrites, parseBody } from '@/lib/coach-storefront/http'
import { canSellInShop } from '@/lib/shop/products'
import { livePayoutStripe, withdraw } from '@/lib/shop/payouts'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    if (!canSellInShop(actor.role)) throw new HttpError(403, 'Your account cannot sell in the shop.')
    limitWrites(actor, 'shop-withdraw', 5)
    const { amountCents } = await parseBody(req, z.object({ amountCents: z.number().int().positive().max(100_000_000).nullish() }))
    const result = await withdraw(actor.userId, amountCents ?? null, await livePayoutStripe())
    if (result.status === 'FAILED') {
      throw new HttpError(502, 'Stripe could not send this withdrawal. The amount is back in your balance; please try again later.')
    }
    return NextResponse.json(result, { status: 201 })
  })
}

/**
 * /api/shop/payout-account -- a seller's withdrawal account (Slice 23c).
 *   POST { returnPath }  start or resume Stripe Express onboarding.
 *   GET                  reconcile with Stripe and report readiness.
 *
 * Stripe collects identity and bank details on its own pages; MyVow never
 * sees them. A coach with a counselor account reuses it.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, HttpError, requireActor, limitWrites, parseBody } from '@/lib/coach-storefront/http'
import { canSellInShop } from '@/lib/shop/products'
import { livePayoutStripe, payoutDestination, startPayoutOnboarding } from '@/lib/shop/payouts'
import { syncConnectAccountState } from '@/lib/escrow/connect-sync'
import { getIdentity } from '@/lib/identity'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'

const safePath = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v.startsWith('/') && !v.startsWith('//'), 'Invalid return path.')

export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    if (!canSellInShop(actor.role)) throw new HttpError(403, 'Your account cannot sell in the shop.')
    limitWrites(actor, 'shop-payout-account', 10)
    const { returnPath } = await parseBody(req, z.object({ returnPath: safePath }))
    const identity = await getIdentity(actor.userId)
    if (!identity?.email) throw new HttpError(409, 'Your account has no email address for Stripe.')
    const base = (process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').replace(/\/+$/, '')
    const sep = returnPath.includes('?') ? '&' : '?'
    const { url } = await startPayoutOnboarding(
      {
        userId: actor.userId,
        email: identity.email,
        returnUrl: `${base}${returnPath}${sep}payouts=done`,
        refreshUrl: `${base}${returnPath}${sep}payouts=retry`,
      },
      await livePayoutStripe()
    )
    return NextResponse.json({ url })
  })
}

export async function GET() {
  return handle(async () => {
    const actor = await requireActor()
    if (!canSellInShop(actor.role)) throw new HttpError(403, 'Your account cannot sell in the shop.')
    // Reconcile on return from Stripe: a dropped webhook must not leave the
    // seller unable to withdraw indefinitely.
    const accountId =
      (await prisma.counselor.findUnique({ where: { userId: actor.userId }, select: { stripeConnectAccountId: true } }))?.stripeConnectAccountId ??
      (await prisma.shopPayoutAccount.findUnique({ where: { userId: actor.userId }, select: { stripeConnectAccountId: true } }))?.stripeConnectAccountId ??
      null
    if (accountId) {
      try {
        const flags = await (await livePayoutStripe()).retrieveAccountFlags(accountId)
        await syncConnectAccountState({ stripeConnectAccountId: accountId, flags })
      } catch {
        console.warn('[shop-payouts] could not reconcile the payout account')
      }
    }
    return NextResponse.json({ destination: await payoutDestination(actor.userId) })
  })
}

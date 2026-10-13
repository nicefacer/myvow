/**
 * POST /api/coach/products/[productId]/checkout -- buy one package of a coach
 * product (Slice 22c, spec 5.2). Replaces the dead end where "Book now"
 * pointed at the membership checkout.
 *
 * Order matters:
 *  1. Signed in (401), rate-limited.
 *  2. The product is published, the package is its own, the buyer is not the
 *     coach, and the coach can be paid out -- read-only, so nothing is written
 *     before the gates below.
 *  3. The buyer is reachable (428), as on every paid flow.
 *  4. requireClinicalGates: a product from a clinical therapist is paid
 *     counselling time, so paying for it is first service delivery and owes
 *     the notice under 45 CFR 164.520(c)(2)(i) and a signed BAA -- the same
 *     reasoning the quote-acceptance route records. Pastoral coaches pass.
 *  5. The order is created with the take frozen, then the Stripe session.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { handle, HttpError, requireActor, limitWrites, parseBody } from '@/lib/coach-storefront/http'
import { liveStripe, resolvePurchasable, startProductCheckout } from '@/lib/coach-products/orders'
import { requireContactDetails } from '@/lib/contact-details-guard'
import { requireClinicalGates } from '@/lib/consent'
import { clinicalGateRefusal } from '@/lib/clinical-gate-response'
import { getIdentity } from '@/lib/identity'
import { recordEvent } from '@/lib/coach-storefront/events'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ productId: string }> }

const bodySchema = z.object({ packageId: z.string().trim().min(1).max(64) })

export async function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-product-checkout', 10)
    const { productId } = await ctx.params
    const { packageId } = await parseBody(req, bodySchema)

    const purchasable = await resolvePurchasable(productId, packageId, actor.userId)

    // Where a buyer stopped before reaching payment is what My Bookings'
    // checkout panel reports (spec 6.1); the stage, never who it was.
    const stopped = (stage: string) =>
      recordEvent({ profileId: purchasable.product.profile.id, kind: 'CHECKOUT_FAILED', targetKey: `stage:${stage}` })

    const contactGate = await requireContactDetails(actor.userId, { redirect: '/client/dashboard/settings' })
    if (contactGate) {
      await stopped('contact-details')
      return contactGate
    }

    const buyer = await prisma.user.findUnique({ where: { id: actor.userId }, select: { subjectId: true } })
    if (!buyer?.subjectId) throw new HttpError(409, 'Your account cannot make purchases yet.')
    try {
      await requireClinicalGates({ counselorId: purchasable.counselorId, subjectId: buyer.subjectId })
    } catch (err) {
      const refusal = clinicalGateRefusal(err, { subjectId: buyer.subjectId, route: 'coach/products/checkout' })
      if (refusal) {
        await stopped('clinical-gate')
        return refusal
      }
      throw err
    }

    const identity = await getIdentity(actor.userId)
    if (!identity?.email) throw new HttpError(409, 'Your account has no email address for the receipt.')

    const { checkoutUrl, orderId } = await startProductCheckout(
      { purchasable, buyerUserId: actor.userId, buyerEmail: identity.email },
      await liveStripe()
    )
    return NextResponse.json({ checkoutUrl, orderId }, { status: 201 })
  })
}

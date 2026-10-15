/**
 * POST /api/coach/offers/[quoteId]/accept -- the buyer accepts an in-chat
 * offer into escrow (spec 4.5, slice 22b-2).
 *
 * Follows POST /api/counseling/quotes/[quoteId]/accept, which is the same
 * operation, and tightens it in two places: another person's offer is a 404
 * (that route answers 403), and the offer is CLAIMED atomically before any
 * escrow exists, so a double-click cannot create two escrows.
 *
 * Order matters and is the whole point of this route:
 *  1. Signed in, rate-limited.
 *  2. The offer is the caller's (404 otherwise -- not theirs and does not
 *     exist are the same answer).
 *  3. It is still open (409, naming why not).
 *  4. The buyer is reachable (428), as on every paid flow.
 *  5. requireClinicalGates -- BEFORE any escrow exists. A bespoke price from a
 *     clinical therapist starts the same covered-entity relationship a
 *     booking does: it owes the notice under 45 CFR 164.520(c)(2)(i) and a
 *     signed BAA. Pastoral coaches pass straight through.
 *  6. Claim SENT -> ACCEPTED with one updateMany; the loser of a race is 409.
 *  7. createBooking, then record the escrow on the offer. A failed booking
 *     releases the claim, so a failed charge does not strand an offer nobody
 *     can accept.
 *
 * A PRODUCT_LINK offer takes the same steps 1-6, then goes down the ordinary
 * product checkout (the gig pipeline) at the offer's price instead of escrow:
 * the product and package are re-resolved through resolvePurchasable, so an
 * offer for a product since archived cannot be bought. If that checkout is
 * later abandoned, markOrderExpired reopens the offer.
 *
 * serviceId is null, as createBooking documents for a bespoke quote: the
 * offer's own deliverables and exclusions were agreed and hashed when it was
 * sent, which is what a CoachService row would otherwise have carried.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { handle, HttpError, requireActor, limitWrites } from '@/lib/coach-storefront/http'
import {
  claimOffer,
  effectiveStatus,
  offerForBuyer,
  recordAcceptedEscrow,
  recordAcceptedOrder,
  releaseClaim,
} from '@/lib/coach-offers/offers'
import { liveStripe, resolvePurchasable, startProductCheckout } from '@/lib/coach-products/orders'
import { createBooking } from '@/lib/escrow/ledger'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'
import { requireClinicalGates } from '@/lib/consent'
import { clinicalGateRefusal } from '@/lib/clinical-gate-response'
import { requireContactDetails } from '@/lib/contact-details-guard'
import { getIdentity } from '@/lib/identity'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ quoteId: string }> }

const NOT_OPEN: Record<string, string> = {
  EXPIRED: 'This offer has expired. Ask your coach to send a new one.',
  DECLINED: 'You declined this offer. Ask your coach to send a new one.',
  WITHDRAWN: 'Your coach withdrew this offer.',
  ACCEPTED: 'You have already accepted this offer.',
}

export async function POST(_req: Request, ctx: Ctx) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-offers', 20)
    const { quoteId } = await ctx.params

    const buyer = await prisma.user.findUnique({ where: { id: actor.userId }, select: { subjectId: true } })
    if (!buyer?.subjectId) throw new HttpError(404, 'Offer not found.')
    const subjectId = buyer.subjectId

    const offer = await offerForBuyer(quoteId, subjectId)
    if (!offer) throw new HttpError(404, 'Offer not found.')

    const status = effectiveStatus(offer)
    if (status !== 'SENT') {
      throw new HttpError(409, NOT_OPEN[status] ?? 'This offer is no longer open.')
    }

    const contactGate = await requireContactDetails(actor.userId, { redirect: '/client/dashboard/settings' })
    if (contactGate) return contactGate

    // A product offer: check the product can still be bought BEFORE the claim,
    // so an archived product never leaves an offer claimed with nothing behind it.
    const purchasable =
      offer.kind === 'PRODUCT_LINK'
        ? await resolvePurchasable(offer.productId ?? '', offer.packageId ?? '', actor.userId)
        : null
    if (purchasable && purchasable.counselorId !== offer.counselorId) throw new HttpError(404, 'Offer not found.')

    // Before the claim and before any escrow. The counselor comes off the
    // offer, never the request.
    try {
      await requireClinicalGates({ counselorId: offer.counselorId, subjectId })
    } catch (err) {
      const refusal = clinicalGateRefusal(err, { subjectId, route: 'coach/offers/accept' })
      if (refusal) return refusal
      throw err
    }

    // One winner per offer. A lost race, or an offer that expired or was
    // withdrawn since the read above, is the same 409.
    if (!(await claimOffer(quoteId, subjectId))) {
      throw new HttpError(409, 'This offer is no longer open.')
    }

    if (purchasable) {
      let started: { checkoutUrl: string; orderId: string }
      try {
        const identity = await getIdentity(actor.userId)
        if (!identity?.email) throw new Error('buyer has no email on file')
        started = await startProductCheckout(
          { purchasable, buyerUserId: actor.userId, buyerEmail: identity.email, offer: { quoteId, amountCents: offer.amountCents } },
          await liveStripe()
        )
      } catch (err) {
        await releaseClaim(quoteId)
        console.error('[coach-offers] product checkout failed after claim', err instanceof Error ? err.message : typeof err)
        throw new HttpError(502, 'Could not start checkout for this offer. Please try again.')
      }
      await recordAcceptedOrder(quoteId, started.orderId)
      return NextResponse.json({ orderId: started.orderId, checkoutUrl: started.checkoutUrl }, { status: 201 })
    }

    let booking: { escrowId: string; checkoutUrl: string }
    try {
      const identity = await getIdentity(actor.userId)
      if (!identity?.email) throw new Error('buyer has no email on file')
      const coach = await prisma.coachProfile.findUnique({
        where: { counselorId: offer.counselorId },
        select: { handle: true },
      })
      const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
      booking = await createBooking({
        subjectId,
        counselorId: offer.counselorId,
        serviceId: null,
        grossCents: offer.amountCents,
        discountCents: 0,
        discountCodeId: null,
        currency: offer.currency,
        clientEmail: identity.email,
        successUrl: `${baseUrl}/counseling/booking/success?session={CHECKOUT_SESSION_ID}`,
        cancelUrl: coach
          ? `${baseUrl}/meet-your-coach/${encodeURIComponent(coach.handle)}`
          : `${baseUrl}/meet-your-coach`,
        gateway: stripeGateway,
      })
    } catch (err) {
      // Reopen the offer: a failed charge must not leave an ACCEPTED offer with
      // no escrow behind it, which nobody could accept again.
      await releaseClaim(quoteId)
      console.error('[coach-offers] booking failed after claim', err instanceof Error ? err.message : typeof err)
      throw new HttpError(502, 'Could not start checkout for this offer. Please try again.')
    }

    await recordAcceptedEscrow(quoteId, booking.escrowId)
    return NextResponse.json({ escrowId: booking.escrowId, checkoutUrl: booking.checkoutUrl }, { status: 201 })
  })
}

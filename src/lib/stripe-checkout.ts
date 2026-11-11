import Stripe from 'stripe'
import { prisma } from '@/lib/prisma'
import { transitionEscrow } from '@/lib/escrow/ledger'
import { recordProcessorFeeQuietly } from '@/lib/escrow/processor-fee'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'
import { materializePackageSessions } from '@/lib/pricing/package-ledger'
import { openRetainerPeriod } from '@/lib/pricing/retainer-ledger'
import { kindFromMetadataType, type PaymentKind } from '@/lib/escrow/payment-kinds'
import {
  activateAiSubscription,
  markAiSubscriptionPastDue,
  downgradeAiSubscriptionToFree,
  isPaidAiTier,
} from '@/lib/ai-subscription'
import { isBoostPlacement, LEGACY_TIER_DAYS } from '@/lib/pricing/boost-pricing'
import { payAffiliateRewardIfDue } from '@/lib/referral-rewards'
import { markSalePaid } from '@/lib/course-builder/sales'
import { activateChurchSubscription, isSellableChurchTier } from '@/lib/church/subscription'
import { markOrderPaid } from '@/lib/coach-products/orders'
import { markShopOrderPaid } from '@/lib/shop/orders'
import { publishListing } from '@/lib/listings/listings'
import { notifyUser } from '@/lib/notifications/emit'

/**
 * Slice 25c: settle a listing fee. Only a request that is APPROVED and whose
 * frozen fee equals what Stripe charged is put live; anything else is logged
 * and left for an admin, never published on an unverified amount.
 */
export async function settleListingFee(
  session: Pick<Stripe.Checkout.Session, 'id' | 'metadata' | 'amount_total' | 'currency' | 'payment_status'>
): Promise<boolean> {
  const promotionRequestId = session.metadata?.promotionRequestId
  if (!promotionRequestId) return false
  if (session.payment_status && session.payment_status !== 'paid') return false
  const request = await prisma.promotionRequest.findUnique({
    where: { id: promotionRequestId },
    select: { id: true, status: true, userId: true, entityType: true, listingFeeCents: true, listingFeeCurrency: true, details: true },
  })
  if (!request || request.status === 'LIVE') return false
  if (
    request.listingFeeCents === null ||
    session.amount_total !== request.listingFeeCents ||
    (session.currency ?? '').toUpperCase() !== (request.listingFeeCurrency ?? '').toUpperCase()
  ) {
    console.error('[listing-fee] paid amount does not match the frozen fee', { promotionRequestId })
    return false
  }
  const published = await publishListing(request.id, ['APPROVED'], { listingPaidAt: new Date() })
  if (published) {
    const title = (request.details as { title?: string } | null)?.title ?? 'Your listing'
    await notifyUser(request.userId, {
      category: 'billing',
      title: 'Your listing is live',
      message: `Payment received. "${title}" is now listed on MyVow.`,
      area: request.entityType === 'EVENT' ? 'events' : 'programs',
    })
  }
  return published
}

/**
 * Checkout dispatch, lifted out of the route module.
 *
 * A Next route file may only export its HTTP handlers plus a fixed set of
 * config symbols; exporting these two helpers alongside POST failed the route
 * type check and broke `next build` entirely. They were only ever exported to
 * be unit-testable, which a library module serves better anyway.
 */

/**
 * Dispatches one completed checkout to the handler for its payment kind.
 *
 * The `default` branch assigns `kind` to `never`, so this switch is
 * exhaustive by construction: a PaymentKind added to the registry without a
 * case here fails `tsc --noEmit` rather than silently no-opping in production.
 */
export async function handleCheckoutCompleted(
  kind: PaymentKind,
  session: Stripe.Checkout.Session
): Promise<void> {
  switch (kind) {
    case 'course_enrollment': {
      if (!session.metadata?.enrollmentId) return
      // updateMany rather than update: a redelivered event must not throw on
      // a row that has already moved on.
      await prisma.courseEnrollment.updateMany({
        where: { id: session.metadata.enrollmentId, status: 'PENDING_PAYMENT' },
        data: { status: 'ACTIVE' },
      })
      return
    }

    case 'counseling_package': {
      if (!session.metadata?.purchaseId) return
      // Idempotent: materializePackageSessions returns 0 without writing if
      // the sessions already exist, so a redelivered event cannot double them.
      await materializePackageSessions(session.metadata.purchaseId)
      // One charge funds every session, so one lookup records the fee on all
      // of them, apportioned by amount. A redelivered event finds it recorded.
      const first = await prisma.escrowTransaction.findFirst({
        where: { packagePurchaseId: session.metadata.purchaseId },
        orderBy: { packageSessionIndex: 'asc' },
        select: { id: true },
      })
      if (first) await recordProcessorFeeQuietly(first.id, stripeGateway)
      return
    }

    case 'counseling_retainer': {
      if (!session.metadata?.subscriptionRecordId || typeof session.subscription !== 'string') {
        return
      }
      await prisma.retainerSubscription.updateMany({
        where: { id: session.metadata.subscriptionRecordId },
        data: { stripeSubscriptionId: session.subscription },
      })
      return
    }

    case 'provider_training': {
      if (!session.metadata?.subscriptionRecordId || typeof session.subscription !== 'string') {
        return
      }
      // Without this the record keeps its pending_<uuid> placeholder forever
      // and cancelTrainingSubscription can never reach Stripe -- which ROSCA
      // does not permit, since cancelling must be as easy as signing up.
      await prisma.trainingSubscription.updateMany({
        where: { id: session.metadata.subscriptionRecordId },
        data: { stripeSubscriptionId: session.subscription },
      })
      return
    }

    case 'counseling_session': {
      if (!session.metadata?.escrowId) return
      // Idempotent: transitionEscrow no-ops when the status already matches,
      // so a redelivered event produces one state change and one audit row.
      await transitionEscrow({
        escrowId: session.metadata.escrowId,
        to: 'HELD',
        action: 'PAYMENT_CONFIRMED',
        actorClass: 'SYSTEM',
      })
      // The counselor's payout is net of Stripe's actual fee, read from the
      // charge's balance transaction. Recorded now where possible; release
      // reads it again if this could not.
      await recordProcessorFeeQuietly(session.metadata.escrowId, stripeGateway)
      return
    }

    case 'shop_order': {
      // Slice 23: amount-checked against the server-priced order and
      // idempotent. A bare orderId is no longer enough to mark anything paid.
      await markShopOrderPaid(session)
      return
    }

    case 'ai_subscription': {
      const userId = session.metadata?.userId
      const tier = session.metadata?.tier
      if (!userId || !isPaidAiTier(tier)) return
      await activateAiSubscription({
        userId,
        tier,
        stripeCustomerId: typeof session.customer === 'string' ? session.customer : null,
        stripeSubscriptionId: typeof session.subscription === 'string' ? session.subscription : null,
      })
      // Slice 5 affiliate payout: only ChatRestore (paid-tier) purchases
      // qualify, which is exactly this payment kind. A no-op for anyone not
      // referred, and idempotent against a redelivered webhook.
      await payAffiliateRewardIfDue(userId)
      return
    }

    case 'church_subscription': {
      const churchId = session.metadata?.churchId
      const tier = session.metadata?.tier
      if (!churchId || !isSellableChurchTier(tier)) return
      // Idempotent: a redelivered event writes the same plan, seats and ids.
      await activateChurchSubscription({
        churchId,
        tier,
        stripeCustomerId: typeof session.customer === 'string' ? session.customer : null,
        stripeSubscriptionId: typeof session.subscription === 'string' ? session.subscription : null,
      })
      return
    }

    case 'event_ticket': {
      const registrationId = session.metadata?.registrationId
      if (!registrationId) return
      // updateMany rather than update: a redelivered event must not throw on
      // a registration that has already moved past 'pending_payment', and its
      // count (0 or 1) tells us whether this delivery is the one that should
      // also claim the seat -- a redelivery must not double-count it.
      const updated = await prisma.eventRegistration.updateMany({
        where: { id: registrationId, status: 'pending_payment' },
        data: {
          status: 'confirmed',
          amountPaid: (session.amount_total ?? 0) / 100,
        },
      })
      if (updated.count > 0) {
        const registration = await prisma.eventRegistration.findUnique({
          where: { id: registrationId },
          select: { eventId: true },
        })
        if (registration) {
          await prisma.event.update({
            where: { id: registration.eventId },
            data: { registeredCount: { increment: 1 } },
          })
        }
      }
      return
    }

    case 'promotion_fee': {
      const promotionRequestId = session.metadata?.promotionRequestId
      if (!promotionRequestId) return

      // Spec 6.4: what this session bought was frozen into its metadata at
      // checkout from BoostPricing. A session created before that change
      // carries only the legacy feeTier; it still gets what it paid for.
      const metaPlacement = session.metadata?.placement
      const legacyTier = session.metadata?.feeTier
      const placement = isBoostPlacement(metaPlacement) ? metaPlacement : null
      const frozenDays = Number.parseInt(session.metadata?.boostDays ?? '', 10)
      const frozenCents = Number.parseInt(session.metadata?.amountCents ?? '', 10)
      const boostDays =
        placement && Number.isInteger(frozenDays) && frozenDays > 0
          ? frozenDays
          : legacyTier && LEGACY_TIER_DAYS[legacyTier]
            ? LEGACY_TIER_DAYS[legacyTier]
            : null
      if (!boostDays) {
        console.error('[promotion_fee] session carries no boost terms', { promotionRequestId })
        return
      }
      // A session whose charge does not match its frozen price is not a
      // payment for this boost.
      if (placement && session.amount_total !== frozenCents) {
        console.error('[promotion_fee] paid amount does not match the frozen price', { promotionRequestId })
        return
      }

      const request = await prisma.promotionRequest.findUnique({
        where: { id: promotionRequestId },
        select: { id: true, status: true, entityType: true, entityId: true },
      })
      // Idempotent: a redelivered event finds the request already LIVE and
      // does nothing further, so the entity is never re-published/re-boosted.
      if (!request || request.status === 'LIVE') return

      const boostedUntil = new Date(Date.now() + boostDays * 86_400_000)

      if (request.entityType === 'EVENT') {
        await prisma.event.update({
          where: { id: request.entityId },
          data: { status: 'PUBLISHED', boostedUntil },
        })
      } else if (request.entityType === 'PROGRAM') {
        await prisma.programListing.update({
          where: { id: request.entityId },
          data: { status: 'PUBLISHED', boostedUntil },
        })
      } else if (request.entityType === 'GROUP') {
        // A group is already usable pre-promotion (private by default); the
        // fee only makes it discoverable in the public directory. isPrivate
        // is left untouched -- listed and private are independent, joining
        // still needs the invite code either way.
        await prisma.group.update({
          where: { id: request.entityId },
          data: { isListed: true, boostedUntil },
        })
      } else if (request.entityType === 'COACH_PROFILE') {
        // Slice 22 (6.4). The storefront is already published; the boost only
        // moves it up the directory until boostedUntil passes, with no job.
        await prisma.coachProfile.update({
          where: { id: request.entityId },
          data: { boostedUntil, boostPlacement: placement ?? 'DIRECTORY_TOP' },
        })
      }

      await prisma.promotionRequest.update({
        where: { id: promotionRequestId },
        data: {
          status: 'LIVE',
          ...(placement
            ? { placement, amountCents: frozenCents, boostDays }
            : { feeTier: legacyTier ?? null, boostDays }),
        },
      })
      return
    }

    case 'listing_fee': {
      // Slice 25c: the listing fee for an approved PAID event/program.
      // Idempotent through publishListing's status precondition, and refused
      // when the charge does not match the fee frozen at checkout.
      await settleListingFee(session)
      return
    }

    case 'coach_course': {
      // Idempotent and amount-checked inside markSalePaid; a delayed payment
      // method completes unpaid and is settled by
      // checkout.session.async_payment_succeeded instead.
      await markSalePaid(session)
      return
    }

    case 'coach_product': {
      // Slice 22c. Idempotent and amount-checked inside markOrderPaid; a
      // delayed payment method settles via async_payment_succeeded.
      await markOrderPaid(session)
      return
    }

    default: {
      // Exhaustiveness guard: every PaymentKind must have a case above. If a
      // kind is later added to the registry without a branch here, `kind`
      // ceases to narrow to `never` and this assignment fails `tsc --noEmit` --
      // turning "recognized kind, silently unhandled" into a build error. The
      // throw is unreachable today (the caller has already rejected an
      // unrecognized type) but makes the guarantee observable at runtime too.
      const _exhaustive: never = kind
      throw new Error(`Unhandled payment kind: ${String(_exhaustive)}`)
    }
  }
}

/**
 * Resolves a completed-checkout session to its payment kind and dispatches it.
 *
 * An unrecognised or absent metadata type is money taken with nothing to
 * record it against: logged loudly, but not thrown and not retried -- no
 * version of this code will ever understand the payload, so asking Stripe to
 * redeliver it forever helps nobody. Extracted from POST so this exact
 * decision is unit-testable without a signed-request harness.
 */
export async function dispatchCheckoutCompleted(
  session: Stripe.Checkout.Session
): Promise<void> {
  const kind = kindFromMetadataType(session.metadata?.type)
  if (kind === null) {
    console.error('[webhook] checkout completed with an unrecognised metadata type', {
      sessionId: session.id,
      metadataType: session.metadata?.type ?? null,
    })
    return
  }
  await handleCheckoutCompleted(kind, session)
}

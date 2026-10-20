/**
 * Selling coach products (Slice 22c, spec 5.1-5.3). Model B: a gig.
 *
 * Mirrors Slice 11's course sales (src/lib/course-builder/sales.ts) rather
 * than escrow, per owner decision A1 -- separate charges and transfers, so
 * MyVow never holds funds outside Stripe:
 *
 *   1. checkout   the buyer pays the PLATFORM account. The take rate is
 *                 resolved for the coach (activePlatformFeeBps) and FROZEN on
 *                 the order; the title and package are snapshotted.
 *   2. paid       webhook: PENDING -> PAID, dueAt from the package's delivery
 *                 days. Idempotent: a redelivered event changes nothing.
 *   3. delivery   coach PAID -> DELIVERING -> DELIVERED; the buyer ACCEPTS or
 *                 sends it back once; an unanswered delivery is accepted for
 *                 the buyer after COACH_PRODUCT_ACCEPTANCE_DAYS.
 *   4. release    cron: COACH_PRODUCT_PAYOUT_HOLD_DAYS after ACCEPTED, read
 *                 Stripe's ACTUAL processor fee (never estimated) and credit
 *                 gross - take - fee, never below zero, to the coach's MyVow
 *                 WALLET in the claim's transaction (owner decision
 *                 2026-10-14: held until the work is done, then released to
 *                 the wallet; the coach withdraws to their bank from there).
 *   5. refund     admin: before release a plain refund; after it, the refund
 *                 plus the earning taken back from the wallet (or a reversal
 *                 of a pre-wallet bank transfer).
 *
 * Tax (spec 5.3, Reading A) is Stripe Tax added ON TOP of the price when
 * Stripe Tax is on (unless STRIPE_TAX_ENABLED=false). It is recorded as taxCents and never enters the
 * payout arithmetic: it was never the coach's money, and it must not become a
 * third deduction from her share.
 *
 * Nothing a coach wrote reaches Stripe: the line item, receipt and statement
 * say "MyVow service", and the return URLs carry ids only.
 *
 * Route-level concerns -- sign-in, contact details, the clinical gate, admin
 * role -- live in the routes. Every status change here is an updateMany whose
 * WHERE names the owner AND the legal source statuses from order-state.ts, so
 * a raced second move changes nothing.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type Stripe from 'stripe'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { specFor } from '@/lib/escrow/payment-kinds'
import { splitFee, settleProcessorFee } from '@/lib/escrow/money'
import { activePlatformFeeBps } from '@/lib/escrow/ledger'
import type { SettledProcessorFee } from '@/lib/escrow/gateway'
import type { CourseSalesStripe } from '@/lib/course-builder/sales'
// The dependency-free error the route handle() maps -- not HttpError, whose
// module pulls next-auth into the Stripe webhook's import graph.
import { CourseBuilderError as HttpError } from '@/lib/course-builder/errors'
import { notify } from '@/lib/notifications/notify'
import { creditEarning, returnChargebackOfUnreleasedSale, reverseEarning } from '@/lib/wallet/wallet'
import { recordEvent } from '@/lib/coach-storefront/events'
import { acceptanceDays, payoutHoldDays, sourcesFor, type OrderStatus } from './order-state'

/** The Stripe surface is the course one: same calls, same test double. */
export type ProductSalesStripe = CourseSalesStripe
export { liveStripe } from '@/lib/course-builder/sales'

export const COACH_PRODUCT_KIND = 'coach_product' as const

const DAY_MS = 24 * 60 * 60 * 1000

function appUrl(): string {
  const url = (process.env.NEXT_PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? '').trim()
  if (!url) throw new Error('NEXT_PUBLIC_APP_URL is not set; checkout cannot build return links.')
  return url.replace(/\/+$/, '')
}

export function stripeTaxEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  // On by default (owner decision 2026-10-14); STRIPE_TAX_ENABLED=false turns it off.
  return env.STRIPE_TAX_ENABLED !== 'false'
}

/** Best-effort notice. Never throws: the state change is already written. */
async function tell(userId: string | null | undefined, title: string, message: string, link: string) {
  if (!userId) return
  try {
    await notify({ userId, category: 'billing', title, message, link })
  } catch {
    console.warn('[coach-product-orders] notification failed')
  }
}

const COACH_BOOKINGS = '/coach/provider-dashboard/bookings'
const BUYER_ORDERS = '/client/dashboard/service-orders'

// ---------------------------------------------------------------------------
// 1. Checkout
// ---------------------------------------------------------------------------

/**
 * The product, package and paid account a checkout would charge, or an
 * HttpError saying why not. Read-only, so the route can run its gates on the
 * result before anything is written.
 */
export async function resolvePurchasable(productId: string, packageId: string, buyerUserId: string) {
  const product = await prisma.coachProduct.findFirst({
    where: { id: productId, visibility: 'PUBLISHED', profile: { isPublished: true } },
    select: {
      id: true,
      slug: true,
      title: true,
      profile: { select: { id: true, userId: true, counselorId: true } },
      packages: { where: { id: packageId } },
    },
  })
  const pkg = product?.packages[0]
  if (!product || !pkg) throw new HttpError(404, 'This service is not available.')
  if (product.profile.userId === buyerUserId) throw new HttpError(400, 'You cannot buy your own service.')
  if (pkg.priceCents <= 0) throw new HttpError(400, 'This package has no price to pay.')

  // Taking money that cannot reach the coach is worse than refusing the sale.
  // A payout (bank) account is not needed (owner decision 2026-10-14): the
  // order is released into the coach's wallet; only a withdrawal needs one.
  const counselor = product.profile.counselorId
    ? await prisma.counselor.findFirst({
        where: { id: product.profile.counselorId, isApproved: true, userId: { not: null } },
        select: { id: true },
      })
    : null
  if (!counselor) throw new HttpError(409, 'This service is not available for purchase right now.')

  return { product, pkg, counselorId: counselor.id, coachUserId: product.profile.userId }
}

export type Purchasable = Awaited<ReturnType<typeof resolvePurchasable>>

export async function startProductCheckout(
  input: {
    purchasable: Purchasable
    buyerUserId: string
    buyerEmail: string
    /**
     * An accepted in-chat PRODUCT_LINK offer: the product is sold at the
     * offer's price, and the order is tied to the offer. The take is computed
     * on that price exactly as on a listed sale.
     */
    offer?: { quoteId: string; amountCents: number }
  },
  stripeApi: ProductSalesStripe,
  env: NodeJS.ProcessEnv = process.env
): Promise<{ checkoutUrl: string; orderId: string }> {
  const { product, pkg, counselorId } = input.purchasable
  const grossCents = input.offer ? input.offer.amountCents : pkg.priceCents
  if (!Number.isInteger(grossCents) || grossCents <= 0) throw new HttpError(400, 'This offer has no price to pay.')
  const feeBps = await activePlatformFeeBps(counselorId)
  const { platformTakeCents } = splitFee(grossCents, feeBps)

  const packageSnapshot: Prisma.InputJsonValue = {
    tier: pkg.tier,
    name: pkg.name,
    description: pkg.description,
    priceCents: pkg.priceCents,
    currency: pkg.currency,
    sessionLengthMinutes: pkg.sessionLengthMinutes,
    sessionCount: pkg.sessionCount,
    deliveryDays: pkg.deliveryDays,
    emailSupport: pkg.emailSupport,
    resources: pkg.resources,
    ...(input.offer ? { offerPriceCents: grossCents } : {}),
  }
  const order = await prisma.coachProductOrder.create({
    data: {
      productId: product.id,
      packageId: pkg.id,
      buyerUserId: input.buyerUserId,
      counselorId,
      titleSnapshot: product.title.slice(0, 200),
      packageSnapshot,
      grossCents,
      currency: pkg.currency.toUpperCase(),
      platformFeeBps: feeBps,
      platformTakeCents,
      quoteId: input.offer?.quoteId ?? null,
    },
    select: { id: true },
  })

  const spec = specFor(COACH_PRODUCT_KIND)
  const base = appUrl()
  try {
    const session = await stripeApi.createCheckoutSession({
      mode: 'payment',
      customer_email: input.buyerEmail,
      line_items: [
        {
          price_data: {
            currency: pkg.currency.toLowerCase(),
            product_data: { name: spec.label },
            unit_amount: grossCents,
            // Tax is added to the price, never taken out of it (Reading A).
            ...(stripeTaxEnabled(env) ? { tax_behavior: 'exclusive' as const } : {}),
          },
          quantity: 1,
        },
      ],
      ...(stripeTaxEnabled(env) ? { automatic_tax: { enabled: true } } : {}),
      payment_intent_data: {
        statement_descriptor_suffix: spec.statementSuffix,
        description: spec.label,
        transfer_group: order.id,
        metadata: { type: spec.metadataType, orderId: order.id },
      },
      metadata: { type: spec.metadataType, orderId: order.id },
      // Ids only: nothing a coach wrote goes to Stripe.
      success_url: `${base}${BUYER_ORDERS}?order=${order.id}&purchase=complete`,
      cancel_url: `${base}${BUYER_ORDERS}?purchase=cancelled`,
    })
    if (!session.url) throw new Error('Stripe returned a checkout session with no URL')
    await prisma.coachProductOrder.update({ where: { id: order.id }, data: { stripeCheckoutSessionId: session.id } })
    await recordEvent({ profileId: product.profile.id, kind: 'CHECKOUT_STARTED', targetKey: `product:${product.slug}` })
    return { checkoutUrl: session.url, orderId: order.id }
  } catch (err) {
    await recordEvent({ profileId: product.profile.id, kind: 'CHECKOUT_FAILED', targetKey: 'stage:payment-provider' })
    // No session means nothing can ever pay this order: close it rather than
    // leaving a PENDING row that looks like a checkout in progress.
    await prisma.coachProductOrder.updateMany({
      where: { id: order.id, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    })
    throw err
  }
}

// ---------------------------------------------------------------------------
// 2. Webhook: paid / expired
// ---------------------------------------------------------------------------

type PaidSession = Pick<
  Stripe.Checkout.Session,
  'id' | 'metadata' | 'amount_total' | 'amount_subtotal' | 'currency' | 'payment_status' | 'payment_intent' | 'total_details'
>

/**
 * Idempotent: a redelivered event finds the order already PAID and changes
 * nothing. A session whose price, tax or currency does not match the order is
 * refused loudly -- that is not a payment for this order.
 */
export async function markOrderPaid(session: PaidSession, now: Date = new Date()): Promise<{ updated: boolean }> {
  const orderId = session.metadata?.orderId
  if (!orderId) return { updated: false }
  if (session.payment_status !== 'paid') return { updated: false }
  const order = await prisma.coachProductOrder.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      grossCents: true,
      currency: true,
      packageSnapshot: true,
      stripeCheckoutSessionId: true,
      buyerUserId: true,
      counselor: { select: { userId: true } },
      product: { select: { profileId: true, slug: true } },
    },
  })
  if (!order) return { updated: false }
  if (order.stripeCheckoutSessionId && order.stripeCheckoutSessionId !== session.id) {
    console.error('[coach-product-orders] session does not belong to order', { orderId })
    return { updated: false }
  }
  const taxCents = session.total_details?.amount_tax ?? 0
  const subtotal = session.amount_subtotal ?? session.amount_total
  if (
    subtotal !== order.grossCents ||
    session.amount_total !== order.grossCents + taxCents ||
    (session.currency ?? '').toUpperCase() !== order.currency
  ) {
    console.error('[coach-product-orders] paid amount does not match order', { orderId })
    return { updated: false }
  }

  const deliveryDays = (order.packageSnapshot as { deliveryDays?: unknown } | null)?.deliveryDays
  const dueAt = typeof deliveryDays === 'number' && deliveryDays > 0 ? new Date(now.getTime() + deliveryDays * DAY_MS) : null
  const paymentIntentId =
    typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null

  const res = await prisma.coachProductOrder.updateMany({
    where: { id: order.id, status: { in: sourcesFor('PAID', 'SYSTEM') } },
    data: {
      status: 'PAID',
      paidAt: now,
      dueAt,
      taxCents,
      stripePaymentIntentId: paymentIntentId,
      stripeCheckoutSessionId: session.id,
    },
  })
  if (res.count === 0) return { updated: false }
  await recordEvent({ profileId: order.product.profileId, kind: 'CHECKOUT_SUCCEEDED', targetKey: `product:${order.product.slug}` })
  await tell(order.counselor.userId, 'New order', 'A client bought one of your services.', COACH_BOOKINGS)
  return { updated: true }
}

export async function markOrderExpired(session: Pick<Stripe.Checkout.Session, 'id' | 'metadata'>) {
  const orderId = session.metadata?.orderId
  if (!orderId) return
  const res = await prisma.coachProductOrder.updateMany({
    where: { id: orderId, status: { in: sourcesFor('CANCELLED', 'SYSTEM') } },
    data: { status: 'CANCELLED' },
  })
  if (res.count === 0) return
  await reopenOfferForOrder(orderId)
  // The buyer reached the payment page and left: spec 6.1 CHECKOUT_ABANDONED.
  const order = await prisma.coachProductOrder.findUnique({
    where: { id: orderId },
    select: { product: { select: { profileId: true, slug: true } } },
  })
  if (order) {
    await recordEvent({ profileId: order.product.profileId, kind: 'CHECKOUT_ABANDONED', targetKey: `product:${order.product.slug}` })
  }
}

/**
 * A PRODUCT_LINK offer whose checkout was abandoned or failed goes back to
 * SENT, so the buyer can accept it again while it is still open. Only the
 * offer tied to THIS order is touched.
 */
export async function reopenOfferForOrder(orderId: string): Promise<void> {
  await prisma.serviceQuote.updateMany({
    where: { acceptedOrderId: orderId, status: 'ACCEPTED' },
    data: { status: 'SENT', acceptedOrderId: null },
  })
}

// ---------------------------------------------------------------------------
// 3. Delivery
// ---------------------------------------------------------------------------

export type MoveResult = 'ok' | 'not_found' | 'conflict'

export type CoachAction = 'start' | 'deliver'
export type BuyerAction = 'accept' | 'send_back'

/** The counselor row behind a coach's own profile, or null. */
async function counselorIdForUser(userId: string): Promise<string | null> {
  const profile = await prisma.coachProfile.findUnique({ where: { userId }, select: { counselorId: true } })
  return profile?.counselorId ?? null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The coach moves her own order. Another coach's order, or one that does not
 * exist, is 'not_found'; hers in the wrong state is 'conflict'.
 */
export async function coachMove(orderId: string, coachUserId: string, action: CoachAction, now: Date = new Date()): Promise<MoveResult> {
  if (!UUID.test(orderId)) return 'not_found'
  const counselorId = await counselorIdForUser(coachUserId)
  if (!counselorId) return 'not_found'
  const owned = await prisma.coachProductOrder.findFirst({
    where: { id: orderId, counselorId },
    select: { id: true, buyerUserId: true },
  })
  if (!owned) return 'not_found'

  const to: OrderStatus = action === 'start' ? 'DELIVERING' : 'DELIVERED'
  const res = await prisma.coachProductOrder.updateMany({
    where: { id: orderId, counselorId, status: { in: sourcesFor(to, 'COACH') } },
    data: action === 'start' ? { status: to, startedAt: now } : { status: to, deliveredAt: now },
  })
  if (res.count === 0) return 'conflict'
  if (action === 'deliver') {
    await tell(owned.buyerUserId, 'Your service was delivered', 'Review it and accept, or send it back.', BUYER_ORDERS)
  }
  return 'ok'
}

/**
 * The buyer accepts a delivery, or sends it back once. Not theirs is
 * 'not_found'; theirs in the wrong state (or a second send-back) is 'conflict'.
 */
export async function buyerMove(orderId: string, buyerUserId: string, action: BuyerAction, now: Date = new Date()): Promise<MoveResult> {
  if (!UUID.test(orderId)) return 'not_found'
  const owned = await prisma.coachProductOrder.findFirst({
    where: { id: orderId, buyerUserId },
    select: { id: true, counselor: { select: { userId: true } } },
  })
  if (!owned) return 'not_found'

  if (action === 'accept') {
    const res = await prisma.coachProductOrder.updateMany({
      where: { id: orderId, buyerUserId, status: { in: sourcesFor('ACCEPTED', 'BUYER') } },
      data: { status: 'ACCEPTED', acceptedAt: now, transferAfter: new Date(now.getTime() + payoutHoldDays() * DAY_MS) },
    })
    if (res.count === 0) return 'conflict'
    await tell(owned.counselor.userId, 'Delivery accepted', 'A client accepted your delivery.', COACH_BOOKINGS)
    return 'ok'
  }

  // Once: sentBackAt is set by the first send-back and blocks the second.
  const res = await prisma.coachProductOrder.updateMany({
    where: { id: orderId, buyerUserId, sentBackAt: null, status: { in: sourcesFor('DELIVERING', 'BUYER') } },
    data: { status: 'DELIVERING', sentBackAt: now, deliveredAt: null },
  })
  if (res.count === 0) return 'conflict'
  await tell(owned.counselor.userId, 'Delivery sent back', 'A client asked for changes to a delivery.', COACH_BOOKINGS)
  return 'ok'
}

// ---------------------------------------------------------------------------
// 4. The sweep: acceptance lapse, then payouts
// ---------------------------------------------------------------------------

export type SweepResult = {
  autoAccepted: number
  examined: number
  transferred: number
  deferred: number
  /** Orders that threw rather than deferring. Each is logged with its cause; the rest of the run went on. */
  failed: number
}

export async function runProductOrderSweep(
  stripeApi: ProductSalesStripe,
  opts: { now?: Date; limit?: number } = {}
): Promise<SweepResult> {
  const now = opts.now ?? new Date()

  // A buyer who never returns must not strand a coach's payout.
  //
  // `disputedAt: null` on both queries is the freeze a claim applies (plan
  // task B4, decision D5): an order under dispute is neither auto-accepted nor
  // paid out, so the money stays MyVow's to refund while the buyer and the
  // coach settle it. Without it a claim filed on day six of the acceptance
  // window would be overtaken by this sweep and the money gone.
  const lapsed = await prisma.coachProductOrder.updateMany({
    where: {
      status: { in: sourcesFor('ACCEPTED', 'SYSTEM') },
      deliveredAt: { lte: new Date(now.getTime() - acceptanceDays() * DAY_MS) },
      disputedAt: null,
    },
    data: { status: 'ACCEPTED', acceptedAt: now, transferAfter: new Date(now.getTime() + payoutHoldDays() * DAY_MS) },
  })

  const due = await prisma.coachProductOrder.findMany({
    where: { status: 'ACCEPTED', transferAfter: { lte: now }, transferredAt: null, disputedAt: null },
    orderBy: { transferAfter: 'asc' },
    take: opts.limit ?? 100,
  })
  let transferred = 0
  let deferred = 0
  let failed = 0
  for (const order of due) {
    // One order per try, as settleDueCourseSales already does for each sale.
    // payOne reaches Stripe, a transaction and a defer() write, any of which
    // can throw; unguarded, one order that reliably does would cost every
    // later order in this run its payout, every hour, for ever.
    try {
      if ((await payOne(order, stripeApi, now)) === 'transferred') transferred += 1
      else deferred += 1
    } catch (err) {
      console.error('[coach-products] releasing an order failed', { orderId: order.id }, err)
      failed += 1
    }
  }
  return { autoAccepted: lapsed.count, examined: due.length, transferred, deferred, failed }
}

async function defer(orderId: string, reason: string): Promise<'deferred'> {
  await prisma.coachProductOrder.update({ where: { id: orderId }, data: { lastTransferError: reason.slice(0, 300) } })
  return 'deferred'
}

/** Gross less the frozen take less the actual processor fee, never below zero. Pure. */
export function productPayoutCents(
  order: { grossCents: number; platformTakeCents: number; refundedBps?: number },
  processorFeeCents: number
): number {
  // What a partial refund leaves the coach (plan task B4). Their share is
  // reduced in the same proportion the buyer was refunded, and the processor
  // fee is split the way escrow splits it -- the platform bears the refunded
  // portion of the fee, the coach bears the rest of it out of what they keep.
  const refundBps = order.refundedBps ?? 0
  const retained = order.grossCents - order.platformTakeCents
  const keptRetained = retained - Math.floor((retained * refundBps) / 10_000)
  return settleProcessorFee({
    counselorRetainedCents: keptRetained,
    processorFeeCents,
    refundBps,
  }).counselorPayoutCents
}

async function payOne(
  order: {
    id: string
    counselorId: string
    grossCents: number
    taxCents: number
    platformTakeCents: number
    refundedBps: number
    currency: string
    stripeCheckoutSessionId: string | null
  },
  stripeApi: ProductSalesStripe,
  now: Date
): Promise<'transferred' | 'deferred'> {
  if (!order.stripeCheckoutSessionId) return defer(order.id, 'no checkout session recorded')
  const counselor = await prisma.counselor.findUnique({ where: { id: order.counselorId }, select: { userId: true } })
  const coachUserId = counselor?.userId
  if (!coachUserId) return defer(order.id, 'the coach has no MyVow account to credit')

  let fee: SettledProcessorFee
  try {
    fee = await stripeApi.settledProcessorFee(order.stripeCheckoutSessionId)
  } catch {
    return defer(order.id, 'could not read the processor fee from Stripe')
  }
  // Refuses to pay while the fee is unknown: never estimated.
  if (fee.status !== 'settled') return defer(order.id, `processor fee ${fee.status}: ${fee.reason}`)
  if (fee.feeCurrency.toUpperCase() !== order.currency || fee.chargeCurrency.toUpperCase() !== order.currency) {
    return defer(order.id, 'processor fee is in a different currency than the order; needs manual settlement')
  }
  // The charge is the price plus any tax Stripe added on top.
  if (fee.chargeAmountCents !== order.grossCents + order.taxCents) return defer(order.id, 'charged amount does not match the order')

  const coachPayoutCents = productPayoutCents(order, fee.feeCents)

  // The claim and the wallet credit are one transaction (owner decision
  // 2026-10-14: released into the coach's wallet, never straight to a bank),
  // so two runs cannot both release, and a release always has its credit.
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.coachProductOrder.updateMany({
      where: { id: order.id, status: 'ACCEPTED', transferredAt: null },
      data: { processorFeeCents: fee.feeCents, coachPayoutCents, transferredAt: now, lastTransferError: null },
    })
    if (claimed.count !== 1) return 'deferred' as const
    if (coachPayoutCents > 0) {
      await creditEarning(tx, {
        userId: coachUserId,
        kind: 'SERVICE_EARNING',
        amountCents: coachPayoutCents,
        sourceRef: `coach-order:${order.id}`,
        note: 'Service order released after the buyer accepted it',
        now,
      })
    }
    return 'transferred' as const
  })
}

// ---------------------------------------------------------------------------
// 5. Refunds (administrators; the route checks the role)
// ---------------------------------------------------------------------------

export async function refundOrder(orderId: string, stripeApi: ProductSalesStripe, now: Date = new Date()) {
  if (!UUID.test(orderId)) throw new HttpError(404, 'Order not found.')
  const order = await prisma.coachProductOrder.findUnique({ where: { id: orderId } })
  if (!order) throw new HttpError(404, 'Order not found.')
  if (order.status === 'REFUNDED') return { status: 'REFUNDED' as const }
  const sources = sourcesFor('REFUNDED', 'ADMIN')
  if (!sources.includes(order.status)) throw new HttpError(409, 'Only a paid order can be refunded.')
  if (!order.stripePaymentIntentId) throw new HttpError(409, 'This order has no recorded payment to refund.')

  // Money back from the coach's side first, so the platform is never out of
  // pocket.
  await takeBackCoachShare(order, stripeApi, now)
  // The whole charge, tax included: the buyer gets back what they paid.
  const refund = await stripeApi.createRefund({ payment_intent: order.stripePaymentIntentId }, `coach-product-refund-${order.id}`)

  // Record the refund only if the order is still as it was read. The hourly
  // sweep can release it between the read above and this write, and releasing
  // does NOT change the status -- payOne claims on (ACCEPTED, transferredAt
  // null) and only sets transferredAt -- so a WHERE naming the status alone
  // would still match, the order would end REFUNDED, and the coach would keep
  // an unreversed SERVICE_EARNING credit: buyer refunded and coach paid.
  // transferredAt is therefore part of the claim. It relies on READ COMMITTED,
  // under which the WHERE is re-evaluated against the committed row, so an
  // order that moved gives count 0. This mirrors refundSale in
  // src/lib/course-builder/sales.ts, where the same race is claimed on status.
  const recordRefund = (transferredAt: Date | null) =>
    prisma.coachProductOrder
      .updateMany({
        where: { id: order.id, status: { in: sources }, transferredAt },
        data: { status: 'REFUNDED', refundedAt: now, stripeRefundId: refund.id },
      })
      .then((r) => r.count === 1)

  if (await recordRefund(order.transferredAt)) {
    await finishRefund(order, now)
    return { status: 'REFUNDED' as const }
  }

  // The buyer has already been refunded, so this cannot be aborted: either the
  // order is finished off correctly or it is flagged loudly.
  const current = await prisma.coachProductOrder.findUnique({ where: { id: order.id } })
  if (current?.status === 'REFUNDED') return { status: 'REFUNDED' as const } // a concurrent refund finished first
  if (current && current.transferredAt && !order.transferredAt && sources.includes(current.status)) {
    // Released underneath us: take the share back now, then claim against what
    // the order actually is.
    await takeBackCoachShare(current, stripeApi, now)
    if (await recordRefund(current.transferredAt)) {
      await finishRefund(current, now)
      return { status: 'REFUNDED' as const }
    }
  }
  console.error('[coach-products] order changed underneath a refund after Stripe refunded the buyer', {
    orderId: order.id,
    readAs: order.status,
    readTransferred: order.transferredAt !== null,
    nowStatus: current?.status ?? null,
    nowTransferred: current?.transferredAt !== null && current !== null,
  })
  throw new HttpError(409, 'The buyer was refunded, but the order changed while it was being refunded and needs manual review.')
}

/**
 * The coach's side of a refund. An order released into the wallet has its
 * earning taken back there (the wallet may go negative; the next earnings repay
 * it); one paid by bank transfer before the wallet existed has that transfer
 * reversed. An order that was never released owes nothing yet.
 *
 * Idempotent: reverseEarning is one per source, and the Stripe reversal carries
 * a fixed idempotency key, so the recovery branch above can call this a second
 * time safely.
 */
async function takeBackCoachShare(
  order: { id: string; counselorId: string; transferredAt: Date | null; coachPayoutCents: number | null; stripeTransferId: string | null },
  stripeApi: ProductSalesStripe,
  now: Date
): Promise<void> {
  if (!order.transferredAt || (order.coachPayoutCents ?? 0) <= 0) return
  if (order.stripeTransferId) {
    await stripeApi.reverseTransfer(order.stripeTransferId, { amount: order.coachPayoutCents as number }, `coach-product-reversal-${order.id}`)
    return
  }
  const counselor = await prisma.counselor.findUnique({ where: { id: order.counselorId }, select: { userId: true } })
  if (!counselor?.userId) {
    // Released, but there is no wallet the credit can have gone to. Loud rather
    // than silent: this is money the coach was paid that nothing is taking back.
    console.error('[coach-products] a released order is being refunded but the coach has no MyVow account to take the earning back from; needs manual review', { orderId: order.id })
    return
  }
  await reverseEarning({
    userId: counselor.userId,
    amountCents: order.coachPayoutCents as number,
    sourceRef: `coach-order:${order.id}`,
    note: 'Service order refunded',
    now,
  })
}

/**
 * After the refund is recorded: give back a card-dispute debit the coach can no
 * longer be repaid by, and tell the buyer.
 *
 * The giveback is for an order that was never released, so it is decided by the
 * order the claim actually matched, never the stale read: an order released
 * during the refund had its debit and reversal netted by reverseEarning, and
 * handing the debit back as well would pay the coach for a sale that was both
 * disputed and refunded. The refund is done and cannot be undone, so a failure
 * here is logged with its cause for a person to finish rather than failing it.
 */
async function finishRefund(order: { id: string; transferredAt: Date | null; buyerUserId: string }, now: Date): Promise<void> {
  if (!order.transferredAt) {
    try {
      await returnChargebackOfUnreleasedSale(`coach-order:${order.id}`, now)
    } catch (err) {
      console.error('[coach-products] the refund is recorded but the card-dispute debit on this order was not returned to the coach; needs manual review', { orderId: order.id }, err)
    }
  }
  await tell(order.buyerUserId, 'Your order was refunded', 'A refund for your service order is on its way.', BUYER_ORDERS)
}

// ---------------------------------------------------------------------------
// 6. Reads for the buyer's orders page and the coach's My Bookings
// ---------------------------------------------------------------------------

/** The fields an order row renders. Never Stripe ids or the take arithmetic. */
const orderRowSelect = {
  id: true,
  titleSnapshot: true,
  packageSnapshot: true,
  grossCents: true,
  taxCents: true,
  currency: true,
  status: true,
  dueAt: true,
  paidAt: true,
  deliveredAt: true,
  sentBackAt: true,
  acceptedAt: true,
  refundedAt: true,
  createdAt: true,
} as const

/** Every order a buyer has paid for, newest first. Abandoned checkouts are not orders. */
export async function listBuyerOrders(buyerUserId: string) {
  return prisma.coachProductOrder.findMany({
    where: { buyerUserId, status: { notIn: ['PENDING', 'CANCELLED'] } },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: orderRowSelect,
  })
}

/**
 * A coach's paid orders, soonest due first (undated last), with what she is
 * owed once each settles. For the My Bookings lanes.
 */
export async function listCoachOrders(coachUserId: string) {
  const counselorId = await counselorIdForUser(coachUserId)
  if (!counselorId) return []
  return prisma.coachProductOrder.findMany({
    where: { counselorId, status: { notIn: ['PENDING', 'CANCELLED'] } },
    orderBy: [{ dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
    take: 200,
    select: { ...orderRowSelect, platformTakeCents: true, coachPayoutCents: true, transferredAt: true },
  })
}

/**
 * Refunds PART of a coach order, because the band settles attended work at
 * 30% to 80% and a gig is attended work (plan task B4, amendment M1).
 *
 * refundOrder above is the whole-order path: it refunds everything, takes the
 * coach's whole share back and closes the order REFUNDED. That is right for a
 * job never attended and wrong for one that was: the coach keeps a share, so
 * the order stays alive and payable for the remainder.
 *
 * Three things happen, in this order, and the order matters:
 *
 *   THE BUYER IS REFUNDED FIRST, through Stripe, with an idempotency key tied
 *   to the order so a repeated call refunds once.
 *   THE SHARE IS RECORDED on the order (refundedBps), which is what makes the
 *   later release pay the coach the remainder instead of the whole.
 *   THE COACH'S SIDE IS TAKEN BACK only if they have already been paid, and
 *   only in proportion.
 *
 * One partial settlement per order, matching one claim per purchase: a second
 * is refused rather than compounded, because two partial refunds of a charge
 * that is already part-refunded is how a buyer ends up with more back than
 * they paid.
 */
export async function refundOrderPartially(
  orderId: string,
  refundBps: number,
  stripeApi: ProductSalesStripe,
  now: Date = new Date()
): Promise<{ refundedCents: number; coachClawbackCents: number }> {
  if (!UUID.test(orderId)) throw new HttpError(404, 'Order not found.')
  if (!Number.isInteger(refundBps) || refundBps <= 0 || refundBps >= 10_000) {
    throw new HttpError(400, 'A partial refund is between 1 and 9999 basis points; use refundOrder for the whole order.')
  }
  const order = await prisma.coachProductOrder.findUnique({ where: { id: orderId } })
  if (!order) throw new HttpError(404, 'Order not found.')
  if (order.status === 'REFUNDED') throw new HttpError(409, 'This order has already been refunded in full.')
  if (order.refundedBps > 0) throw new HttpError(409, 'This order has already been partly refunded.')
  if (!order.stripePaymentIntentId) throw new HttpError(409, 'This order has no recorded payment to refund.')

  // The buyer paid the price plus the tax, and a share of a refund returns a
  // share of both.
  const chargedCents = order.grossCents + order.taxCents
  const refundedCents = Math.floor((chargedCents * refundBps) / 10_000)
  if (refundedCents <= 0) throw new HttpError(409, 'That share of this order rounds to nothing.')

  await stripeApi.createRefund(
    { payment_intent: order.stripePaymentIntentId, amount: refundedCents },
    `coach-product-partial-refund-${order.id}`
  )

  // Recorded conditionally: a concurrent refund of the same order loses here
  // and the buyer is not refunded twice, because Stripe deduplicated the call
  // above on its key.
  const recorded = await prisma.coachProductOrder.updateMany({
    where: { id: order.id, refundedBps: 0 },
    data: { refundedBps: refundBps, disputedAt: null },
  })
  if (recorded.count === 0) {
    console.warn('[coach-products] a partial refund was already recorded for this order', { orderId: order.id })
    return { refundedCents: 0, coachClawbackCents: 0 }
  }

  let coachClawbackCents = 0
  if (order.transferredAt && (order.coachPayoutCents ?? 0) > 0) {
    coachClawbackCents = Math.floor(((order.coachPayoutCents as number) * refundBps) / 10_000)
    if (coachClawbackCents > 0) {
      await takeBackCoachShare(
        { ...order, coachPayoutCents: coachClawbackCents },
        stripeApi,
        now
      )
    }
  }

  console.info('[coach-products] an order was partly refunded', { orderId: order.id, refundBps })
  return { refundedCents, coachClawbackCents }
}

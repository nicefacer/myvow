/**
 * Selling coach courses.
 *
 * Money path (separate charges and transfers, the same pattern as the escrow
 * ledger, so MyVow never holds funds outside Stripe):
 *
 *   1. checkout      the buyer pays the PLATFORM account. The take rate is
 *                    resolved for the coach (activePlatformFeeBps: their
 *                    override, else the platform setting, else the default)
 *                    and FIXED on the sale at this moment.
 *   2. paid          webhook: sale PAID and enrolment ACTIVE. No hold is
 *                    recorded on the sale any more: the clearing period lives
 *                    on the wallet entry (src/lib/money/clearing.ts).
 *   3. settle        read Stripe's ACTUAL processor fee for this charge (never
 *                    estimated) and credit gross - take - fee to the coach's
 *                    WALLET (settleCourseSale), in the same transaction as the
 *                    sale's move to TRANSFERRED. Nothing is transferred to a
 *                    bank here: money leaves the wallet only through the
 *                    Friday settlement run. The agreed terms (TAKE_RATE_TERMS):
 *                    the platform's take plus the processor fee come out of the
 *                    coach's share; the payout never goes below zero. A sale
 *                    paid before this change still carries the transferAfter
 *                    hold it was sold under, and waits it out.
 *   4. refund        admin: before settlement, a plain refund; after it, the
 *                    refund plus the earning taken back from the wallet (or,
 *                    for a sale transferred to the coach's bank before the
 *                    wallet took over, a reversal of that transfer).
 *
 * Nothing a coach wrote reaches Stripe: the line item, receipt and statement
 * say "MyVow learning", never the course title -- a title like "Healing after
 * an affair" on a bank statement is a disclosure.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type Stripe from 'stripe'
import { prisma } from '@/lib/prisma'
import { specFor } from '@/lib/escrow/payment-kinds'
import { splitFee, settleProcessorFee } from '@/lib/escrow/money'
import { activePlatformFeeBps } from '@/lib/escrow/ledger'
import type { SettledProcessorFee } from '@/lib/escrow/gateway'
import { isCourseModerator, type CourseActor } from './permissions'
import { CourseBuilderError } from './errors'
import { notifyUser } from '@/lib/notifications/emit'
import { creditEarning, returnChargebackOfUnreleasedSale, reverseEarning } from '@/lib/wallet/wallet'

/**
 * The Stripe calls this module makes, so tests can substitute them. There is
 * deliberately no way to create a transfer: course money reaches a coach only
 * through the wallet and the Friday run. reverseTransfer exists for sales that
 * were transferred before the wallet took over.
 */
export interface CourseSalesStripe {
  createCheckoutSession(params: Stripe.Checkout.SessionCreateParams): Promise<{ id: string; url: string | null }>
  settledProcessorFee(checkoutSessionId: string): Promise<SettledProcessorFee>
  createRefund(params: Stripe.RefundCreateParams, idempotencyKey: string): Promise<{ id: string }>
  reverseTransfer(transferId: string, params: Stripe.TransferCreateReversalParams, idempotencyKey: string): Promise<{ id: string }>
}

export async function liveStripe(): Promise<CourseSalesStripe> {
  const [{ stripe }, { stripeGateway }] = await Promise.all([import('@/lib/stripe'), import('@/lib/escrow/stripe-gateway')])
  return {
    createCheckoutSession: (p) => stripe.checkout.sessions.create(p),
    settledProcessorFee: (id) => stripeGateway.settledProcessorFee(id),
    createRefund: (p, key) => stripe.refunds.create(p, { idempotencyKey: key }),
    reverseTransfer: (id, p, key) => stripe.transfers.createReversal(id, p, { idempotencyKey: key }),
  }
}

export const COACH_COURSE_KIND = 'coach_course' as const

function appUrl(): string {
  const url = (process.env.NEXT_PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_SITE_URL ?? '').trim()
  if (!url) throw new Error('NEXT_PUBLIC_APP_URL is not set; checkout cannot build return links.')
  return url.replace(/\/+$/, '')
}

// ---------------------------------------------------------------------------
// 1. Checkout
// ---------------------------------------------------------------------------

export async function startCheckout(
  input: {
    course: { id: string; slug: string; priceCents: number; currency: string; ownerUserId: string }
    enrollmentId: string
    buyerUserId: string
    buyerEmail: string
  },
  stripeApi: CourseSalesStripe
): Promise<{ checkoutUrl: string; saleId: string }> {
  const { course } = input
  if (course.priceCents <= 0) throw new CourseBuilderError(400, 'This course is free.')
  const counselor = await prisma.counselor.findFirst({
    where: { userId: course.ownerUserId, isApproved: true, payoutsEnabled: true, stripeConnectAccountId: { not: null } },
    select: { id: true },
  })
  if (!counselor) throw new CourseBuilderError(409, 'This course is not available for purchase right now.')

  const feeBps = await activePlatformFeeBps(counselor.id)
  const { platformTakeCents } = splitFee(course.priceCents, feeBps)
  const sale = await prisma.coachCourseSale.create({
    data: {
      courseId: course.id,
      enrollmentId: input.enrollmentId,
      buyerUserId: input.buyerUserId,
      counselorId: counselor.id,
      grossCents: course.priceCents,
      currency: course.currency,
      platformFeeBps: feeBps,
      platformTakeCents,
    },
    select: { id: true },
  })

  const spec = specFor(COACH_COURSE_KIND)
  const base = appUrl()
  const session = await stripeApi.createCheckoutSession({
    mode: 'payment',
    customer_email: input.buyerEmail,
    line_items: [
      {
        price_data: { currency: course.currency.toLowerCase(), product_data: { name: spec.label }, unit_amount: course.priceCents },
        quantity: 1,
      },
    ],
    payment_intent_data: {
      statement_descriptor_suffix: spec.statementSuffix,
      description: spec.label,
      transfer_group: sale.id,
      metadata: { type: spec.metadataType, saleId: sale.id },
    },
    metadata: { type: spec.metadataType, saleId: sale.id },
    success_url: `${base}/client/dashboard/courses/${course.id}?purchase=complete`,
    // Ids only: the slug is derived from the course title, and nothing a coach
    // wrote goes to Stripe.
    cancel_url: `${base}/client/dashboard/courses?purchase=cancelled`,
  })
  if (!session.url) throw new Error('Stripe returned a checkout session with no URL')
  await prisma.coachCourseSale.update({ where: { id: sale.id }, data: { stripeCheckoutSessionId: session.id } })
  return { checkoutUrl: session.url, saleId: sale.id }
}

// ---------------------------------------------------------------------------
// 2. Webhook: paid / expired
// ---------------------------------------------------------------------------

/**
 * Idempotent: a redelivered event finds the sale already PAID and changes
 * nothing. A session whose amount or currency does not match the sale is
 * refused loudly -- that is not a payment for this sale.
 */
export async function markSalePaid(session: Pick<Stripe.Checkout.Session, 'id' | 'metadata' | 'amount_total' | 'currency' | 'payment_status' | 'payment_intent'>) {
  const saleId = session.metadata?.saleId
  if (!saleId) return { updated: false }
  if (session.payment_status !== 'paid') return { updated: false }
  const sale = await prisma.coachCourseSale.findUnique({
    where: { id: saleId },
    select: { id: true, status: true, grossCents: true, currency: true, enrollmentId: true, courseId: true, stripeCheckoutSessionId: true },
  })
  if (!sale) return { updated: false }
  if (sale.stripeCheckoutSessionId && sale.stripeCheckoutSessionId !== session.id) {
    console.error('[course-sales] session does not belong to sale', { saleId })
    return { updated: false }
  }
  if (session.amount_total !== sale.grossCents || (session.currency ?? '').toUpperCase() !== sale.currency) {
    console.error('[course-sales] paid amount does not match sale', { saleId })
    return { updated: false }
  }
  const now = new Date()
  const paymentIntentId = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null

  const result = await prisma.$transaction(async (tx) => {
    const res = await tx.coachCourseSale.updateMany({
      where: { id: sale.id, status: { in: ['PENDING', 'EXPIRED'] } },
      data: { status: 'PAID', paidAt: now, stripePaymentIntentId: paymentIntentId, stripeCheckoutSessionId: session.id },
    })
    if (res.count === 0) return { updated: false }
    const course = await tx.coachCourse.findUnique({ where: { id: sale.courseId }, select: { liveReleaseId: true } })
    await tx.coachCourseEnrollment.update({
      where: { id: sale.enrollmentId },
      data: { status: 'ACTIVE', enrolledAt: now, ...(course?.liveReleaseId ? { releaseId: course.liveReleaseId } : {}) },
    })
    return { updated: true }
  })
  // Slice 25b: tell the coach, only on the transition (a redelivered webhook
  // returns updated:false above and sends nothing). Never throws.
  if (result.updated) await tellCoachOfSale(sale.id)
  return result
}

/** Best-effort sale notice to the selling coach. No buyer identity, no amounts beyond her own. */
async function tellCoachOfSale(saleId: string): Promise<void> {
  try {
    const row = await prisma.coachCourseSale.findUnique({
      where: { id: saleId },
      select: { counselorId: true, course: { select: { title: true } } },
    })
    if (!row) return
    const counselor = await prisma.counselor.findUnique({ where: { id: row.counselorId }, select: { userId: true } })
    // `store`, not `earnings`: a sale is the shop's day-to-day, and the money
    // arriving is a separate notice under `earnings` below. One switch for
    // both is what the old `sales` category got wrong.
    await notifyUser(counselor?.userId ?? null, {
      category: 'store',
      title: 'New course sale',
      message: `Someone enrolled in "${row.course.title}". Your share is added to your wallet once the sale is settled.`,
      area: 'earnings',
    })
  } catch {
    console.warn('[course-sales] sale notice failed')
  }
}

export async function markSaleExpired(session: Pick<Stripe.Checkout.Session, 'id' | 'metadata'>) {
  const saleId = session.metadata?.saleId
  if (!saleId) return
  await prisma.coachCourseSale.updateMany({ where: { id: saleId, status: 'PENDING' }, data: { status: 'EXPIRED' } })
}

// ---------------------------------------------------------------------------
// 3. Settlement: a sale is released into the coach's wallet
// ---------------------------------------------------------------------------

/** How many sales one sweep settles; the rest wait for the next hourly run. */
const SWEEP_LIMIT = 100

type Settlement = 'settled' | 'deferred' | 'skipped'

export type CourseSettlementRun = { examined: number; settled: number; deferred: number; failed: number }

/**
 * Releases one PAID sale into the selling coach's wallet. Safe to call any
 * number of times and from several processes at once: a sale that is not PAID
 * (already settled, refunded, unpaid) is left alone, and the wallet credit is
 * idempotent per sourceRef.
 *
 * The clearing period is NOT applied here. creditEarning dates the entry's
 * availability itself (clearsAt('SERVICE', now)); passing or adding a window
 * here would make course earnings clear twice over. `now` is the instant of
 * the credit.
 *
 * A sale paid before the wallet took over carries the transferAfter hold it
 * was sold under and is not settled until that has passed. A sale that cannot
 * be settled yet (processor fee not final, no coach account) stays PAID with
 * the reason recorded, for the next sweep.
 *
 * `stripeApi` is for tests; production reads the fee through the live client.
 */
export async function settleCourseSale(saleId: string, now: Date = new Date(), stripeApi?: CourseSalesStripe): Promise<void> {
  await settleOne(saleId, now, stripeApi)
}

/** Settles every PAID sale that is due. Counts only; per-sale failures are logged and do not stop the sweep. */
export async function settleDueCourseSales(
  stripeApi: CourseSalesStripe,
  opts: { now?: Date; limit?: number } = {}
): Promise<CourseSettlementRun> {
  const now = opts.now ?? new Date()
  const due = await prisma.coachCourseSale.findMany({
    // transferAfter is only the grandfathered hold of a sale made before the
    // wallet took over; a newer sale has none and is due as soon as it is PAID.
    // `disputedAt: null` is the freeze a claim applies (plan task B4, decision
    // D5): a disputed sale is not credited to the coach while the two of them
    // are still settling it, because a credit that has cleared is a credit the
    // coach can withdraw.
    where: { status: 'PAID', disputedAt: null, OR: [{ transferAfter: null }, { transferAfter: { lte: now } }] },
    // Least recently touched first: a sale that is deferred is rewritten (its
    // reason is recorded), so it moves to the back instead of starving the rest.
    orderBy: { updatedAt: 'asc' },
    select: { id: true },
    take: opts.limit ?? SWEEP_LIMIT,
  })
  const run: CourseSettlementRun = { examined: due.length, settled: 0, deferred: 0, failed: 0 }
  for (const { id } of due) {
    try {
      const outcome = await settleOne(id, now, stripeApi)
      if (outcome === 'settled') run.settled += 1
      else run.deferred += 1
    } catch (err) {
      console.error('[course-sales] settlement failed', { saleId: id }, err)
      run.failed += 1
    }
  }
  return run
}

async function defer(saleId: string, reason: string): Promise<'deferred'> {
  await prisma.coachCourseSale.update({ where: { id: saleId }, data: { lastTransferError: reason.slice(0, 300) } })
  return 'deferred'
}

async function settleOne(saleId: string, now: Date, stripeApi?: CourseSalesStripe): Promise<Settlement> {
  const sale = await prisma.coachCourseSale.findUnique({
    where: { id: saleId },
    select: { id: true, status: true, counselorId: true, grossCents: true, platformTakeCents: true, currency: true, stripeCheckoutSessionId: true, transferAfter: true },
  })
  if (!sale || sale.status !== 'PAID') return 'skipped'
  if (sale.transferAfter && sale.transferAfter > now) return 'skipped'
  if (!sale.stripeCheckoutSessionId) return defer(sale.id, 'no checkout session recorded')

  const counselor = await prisma.counselor.findUnique({ where: { id: sale.counselorId }, select: { userId: true } })
  const coachUserId = counselor?.userId
  if (!coachUserId) {
    console.warn('[course-sales] sale cannot be settled: the coach has no MyVow account to credit', { saleId: sale.id })
    return defer(sale.id, 'the coach has no MyVow account to credit')
  }

  let fee: SettledProcessorFee
  try {
    fee = await (stripeApi ?? (await liveStripe())).settledProcessorFee(sale.stripeCheckoutSessionId)
  } catch (err) {
    console.error('[course-sales] could not read the processor fee', { saleId: sale.id }, err)
    return defer(sale.id, 'could not read the processor fee from Stripe')
  }
  // Never estimated: no final fee, no settlement.
  if (fee.status !== 'settled') return defer(sale.id, `processor fee ${fee.status}: ${fee.reason}`)
  if (fee.feeCurrency.toUpperCase() !== sale.currency || fee.chargeCurrency.toUpperCase() !== sale.currency) {
    return defer(sale.id, 'processor fee is in a different currency than the sale; needs manual settlement')
  }
  if (fee.chargeAmountCents !== sale.grossCents) return defer(sale.id, 'charged amount does not match the sale')

  const { counselorPayoutCents } = settleProcessorFee({
    counselorRetainedCents: sale.grossCents - sale.platformTakeCents,
    processorFeeCents: fee.feeCents,
    refundBps: 0,
  })

  // The claim and the wallet credit are one transaction: two settlements
  // cannot both release the sale, and a released sale always has its credit
  // (or none owed, when fees consume the coach's share). The conditional
  // claim relies on READ COMMITTED: a second transaction that reaches the same
  // row waits for the first, re-evaluates `status: 'PAID'` after its commit,
  // and gets count 0.
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.coachCourseSale.updateMany({
      where: { id: sale.id, status: 'PAID' },
      data: { status: 'TRANSFERRED', processorFeeCents: fee.feeCents, coachPayoutCents: counselorPayoutCents, transferredAt: now, lastTransferError: null },
    })
    if (claimed.count !== 1) return 'skipped' as const
    if (counselorPayoutCents > 0) {
      await creditEarning(tx, {
        userId: coachUserId,
        kind: 'COURSE_EARNING',
        amountCents: counselorPayoutCents,
        sourceRef: courseSaleRef(sale.id),
        note: 'Course sale released into your wallet',
        now,
      })
    }
    return 'settled' as const
  })
}

/** The ledger's source reference for a course sale: one earning, and at most one reversal, per sale. */
function courseSaleRef(saleId: string): string {
  return `course-sale:${saleId}`
}

// ---------------------------------------------------------------------------
// 4. Refunds (administrators)
// ---------------------------------------------------------------------------

export async function refundSale(actor: CourseActor, saleId: string, stripeApi: CourseSalesStripe, now: Date = new Date()) {
  if (!isCourseModerator(actor.role)) throw new CourseBuilderError(403, 'Only administrators can refund a course purchase.')
  const sale = await prisma.coachCourseSale.findUnique({ where: { id: saleId } })
  if (!sale) throw new CourseBuilderError(404, 'Sale not found.')
  if (sale.status === 'REFUNDED') return { status: 'REFUNDED' as const }
  if (sale.status !== 'PAID' && sale.status !== 'TRANSFERRED') throw new CourseBuilderError(409, 'Only a paid purchase can be refunded.')
  if (!sale.stripePaymentIntentId) throw new CourseBuilderError(409, 'This purchase has no recorded payment to refund.')

  // Money back from the coach's side first, so the platform is never out of
  // pocket for a transfer it can no longer recover.
  await takeBackCoachShare(sale, stripeApi, now)
  const refund = await stripeApi.createRefund({ payment_intent: sale.stripePaymentIntentId }, `coach-course-refund-${sale.id}`)

  // Record the refund only if the sale is still in the status it was read in.
  // A settlement can commit between the read above and this write (the sale
  // moves PAID -> TRANSFERRED and the coach is credited); an unconditional
  // write would mark the sale REFUNDED while the coach keeps that credit.
  // Conditional claim: it relies on READ COMMITTED, under which the WHERE is
  // re-evaluated against the committed row, so a sale that moved gives count 0.
  const recordRefund = (from: 'PAID' | 'TRANSFERRED') =>
    prisma.$transaction(async (tx) => {
      const moved = await tx.coachCourseSale.updateMany({
        where: { id: sale.id, status: from },
        data: { status: 'REFUNDED', refundedAt: now, stripeRefundId: refund.id },
      })
      if (moved.count !== 1) return false
      await tx.coachCourseEnrollment.update({ where: { id: sale.enrollmentId }, data: { status: 'REFUNDED' } })
      return true
    })
  if (await recordRefund(sale.status)) {
    // A sale that was never released was never credited to the coach, so a card
    // dispute that already took its share from the wallet has nothing left to
    // be repaid by: give it back. (A released sale's debit and reversal were
    // netted by reverseEarning above.)
    if (sale.status === 'PAID') await giveBackDisputeDebit(sale.id, now)
    return { status: 'REFUNDED' as const }
  }

  // The buyer has already been refunded, so this cannot be aborted: either the
  // sale is finished off correctly or it is flagged loudly.
  const current = await prisma.coachCourseSale.findUnique({ where: { id: sale.id } })
  if (current?.status === 'REFUNDED') return { status: 'REFUNDED' as const } // a concurrent refund finished first
  if (current?.status === 'TRANSFERRED' && sale.status === 'PAID') {
    await takeBackCoachShare(current, stripeApi, now)
    if (await recordRefund('TRANSFERRED')) return { status: 'REFUNDED' as const }
  }
  console.error('[course-sales] sale changed underneath a refund after Stripe refunded the buyer', { saleId: sale.id, readAs: sale.status, nowStatus: current?.status ?? null })
  throw new CourseBuilderError(409, 'The buyer was refunded, but the sale changed while it was being refunded and needs manual review.')
}

/**
 * A sale transferred to the coach's bank before the wallet took over has that
 * transfer reversed, because that money genuinely left. A sale released into
 * the wallet has its earning taken back there (the wallet may go negative; the
 * next earnings repay it). A sale still PAID owes the coach nothing yet.
 * Idempotent: reverseEarning is one per source, and a Stripe reversal carries a
 * fixed idempotency key.
 */
async function takeBackCoachShare(
  sale: { id: string; status: string; stripeTransferId: string | null; coachPayoutCents: number | null },
  stripeApi: CourseSalesStripe,
  now: Date
): Promise<void> {
  if (sale.status !== 'TRANSFERRED' || (sale.coachPayoutCents ?? 0) <= 0) return
  if (sale.stripeTransferId) {
    await stripeApi.reverseTransfer(sale.stripeTransferId, { amount: sale.coachPayoutCents as number }, `coach-course-reversal-${sale.id}`)
    return
  }
  const sourceRef = courseSaleRef(sale.id)
  const credit = await prisma.shopSellerLedgerEntry.findUnique({
    where: { sourceRef_kind: { sourceRef, kind: 'COURSE_EARNING' } },
    select: { sellerUserId: true, amountCents: true },
  })
  // Neither a transfer nor a wallet credit: how this sale was paid out is
  // unknown, so reversing anything would be a guess about money.
  if (!credit) throw new CourseBuilderError(409, 'This sale has no recorded transfer or wallet credit to take back; it needs manual review.')
  await reverseEarning({ userId: credit.sellerUserId, amountCents: credit.amountCents, sourceRef, note: 'Course purchase refunded', now })
}

/**
 * The refund is done and cannot be undone, so a failure here must not fail it;
 * it is logged with its cause and the sale for a person to finish, never lost.
 */
async function giveBackDisputeDebit(saleId: string, now: Date): Promise<void> {
  try {
    await returnChargebackOfUnreleasedSale(courseSaleRef(saleId), now)
  } catch (err) {
    console.error('[course-sales] the refund is recorded but the card-dispute debit on this sale was not returned to the coach; needs manual review', { saleId }, err)
  }
}

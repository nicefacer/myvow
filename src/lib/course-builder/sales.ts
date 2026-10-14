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
 *   2. paid          webhook: sale PAID, enrolment ACTIVE, and a hold starts
 *                    (COURSE_PAYOUT_HOLD_DAYS, default 7) so a refund can be
 *                    made before any money moves to the coach.
 *   3. release       cron: after the hold (the escrow), read Stripe's ACTUAL
 *                    processor fee for this charge (never estimated) and
 *                    credit gross - take - fee to the coach's MyVow WALLET,
 *                    in the same transaction as the claim (owner decision
 *                    2026-10-14: nobody is paid straight to a bank; the coach
 *                    withdraws from the wallet). The agreed terms
 *                    (TAKE_RATE_TERMS): the platform's take plus the
 *                    processor fee come out of the coach's share; the payout
 *                    never goes below zero.
 *   4. refund        admin: before release, a plain refund; after it, the
 *                    refund plus the earning taken back from the wallet (or,
 *                    for a sale paid out before the wallet, a reversal of the
 *                    old transfer).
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
import { creditEarning, reverseEarning } from '@/lib/wallet/wallet'

/** The Stripe calls this module makes, so tests can substitute them. */
export interface CourseSalesStripe {
  createCheckoutSession(params: Stripe.Checkout.SessionCreateParams): Promise<{ id: string; url: string | null }>
  settledProcessorFee(checkoutSessionId: string): Promise<SettledProcessorFee>
  paymentIntentForSession(checkoutSessionId: string): Promise<{ paymentIntentId: string; chargeId: string | null } | null>
  createTransfer(params: Stripe.TransferCreateParams, idempotencyKey: string): Promise<{ id: string }>
  createRefund(params: Stripe.RefundCreateParams, idempotencyKey: string): Promise<{ id: string }>
  reverseTransfer(transferId: string, params: Stripe.TransferCreateReversalParams, idempotencyKey: string): Promise<{ id: string }>
}

export async function liveStripe(): Promise<CourseSalesStripe> {
  const [{ stripe }, { stripeGateway }] = await Promise.all([import('@/lib/stripe'), import('@/lib/escrow/stripe-gateway')])
  return {
    createCheckoutSession: (p) => stripe.checkout.sessions.create(p),
    settledProcessorFee: (id) => stripeGateway.settledProcessorFee(id),
    async paymentIntentForSession(id) {
      const session = await stripe.checkout.sessions.retrieve(id, { expand: ['payment_intent'] })
      const pi = session.payment_intent
      if (!pi) return null
      if (typeof pi === 'string') return { paymentIntentId: pi, chargeId: null }
      const charge = typeof pi.latest_charge === 'string' ? pi.latest_charge : pi.latest_charge?.id ?? null
      return { paymentIntentId: pi.id, chargeId: charge }
    },
    createTransfer: (p, key) => stripe.transfers.create(p, { idempotencyKey: key }),
    createRefund: (p, key) => stripe.refunds.create(p, { idempotencyKey: key }),
    reverseTransfer: (id, p, key) => stripe.transfers.createReversal(id, p, { idempotencyKey: key }),
  }
}

export const COACH_COURSE_KIND = 'coach_course' as const

export function payoutHoldDays(env: NodeJS.ProcessEnv = process.env): number {
  const v = Number.parseInt(env.COURSE_PAYOUT_HOLD_DAYS ?? '', 10)
  return Number.isInteger(v) && v >= 0 && v <= 90 ? v : 7
}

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
  // No payout (bank) account is needed to sell (owner decision 2026-10-14):
  // the sale is released into the coach's wallet, and only a withdrawal
  // needs one.
  const counselor = await prisma.counselor.findFirst({
    where: { userId: course.ownerUserId, isApproved: true },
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
  const transferAfter = new Date(now.getTime() + payoutHoldDays() * 24 * 60 * 60 * 1000)
  const paymentIntentId = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null

  return prisma.$transaction(async (tx) => {
    const res = await tx.coachCourseSale.updateMany({
      where: { id: sale.id, status: { in: ['PENDING', 'EXPIRED'] } },
      data: { status: 'PAID', paidAt: now, transferAfter, stripePaymentIntentId: paymentIntentId, stripeCheckoutSessionId: session.id },
    })
    if (res.count === 0) return { updated: false }
    const course = await tx.coachCourse.findUnique({ where: { id: sale.courseId }, select: { liveReleaseId: true } })
    await tx.coachCourseEnrollment.update({
      where: { id: sale.enrollmentId },
      data: { status: 'ACTIVE', enrolledAt: now, ...(course?.liveReleaseId ? { releaseId: course.liveReleaseId } : {}) },
    })
    return { updated: true }
  })
}

export async function markSaleExpired(session: Pick<Stripe.Checkout.Session, 'id' | 'metadata'>) {
  const saleId = session.metadata?.saleId
  if (!saleId) return
  await prisma.coachCourseSale.updateMany({ where: { id: saleId, status: 'PENDING' }, data: { status: 'EXPIRED' } })
}

// ---------------------------------------------------------------------------
// 3. Payouts
// ---------------------------------------------------------------------------

export type PayoutRunResult = { examined: number; transferred: number; deferred: number }

export async function runCoursePayouts(stripeApi: CourseSalesStripe, opts: { now?: Date; limit?: number } = {}): Promise<PayoutRunResult> {
  const now = opts.now ?? new Date()
  const due = await prisma.coachCourseSale.findMany({
    where: { status: 'PAID', transferAfter: { lte: now } },
    orderBy: { transferAfter: 'asc' },
    take: opts.limit ?? 100,
  })
  let transferred = 0
  let deferred = 0
  for (const sale of due) {
    const outcome = await payOne(sale, stripeApi)
    if (outcome === 'transferred') transferred += 1
    else deferred += 1
  }
  return { examined: due.length, transferred, deferred }
}

async function defer(saleId: string, reason: string): Promise<'deferred'> {
  await prisma.coachCourseSale.update({ where: { id: saleId }, data: { lastTransferError: reason.slice(0, 300) } })
  return 'deferred'
}

async function payOne(
  sale: { id: string; counselorId: string; grossCents: number; platformTakeCents: number; currency: string; stripeCheckoutSessionId: string | null },
  stripeApi: CourseSalesStripe
): Promise<'transferred' | 'deferred'> {
  if (!sale.stripeCheckoutSessionId) return defer(sale.id, 'no checkout session recorded')
  const counselor = await prisma.counselor.findUnique({ where: { id: sale.counselorId }, select: { userId: true } })
  const coachUserId = counselor?.userId
  if (!coachUserId) return defer(sale.id, 'the coach has no MyVow account to credit')

  let fee: SettledProcessorFee
  try {
    fee = await stripeApi.settledProcessorFee(sale.stripeCheckoutSessionId)
  } catch {
    return defer(sale.id, 'could not read the processor fee from Stripe')
  }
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

  // The claim and the wallet credit are one transaction: two runs cannot both
  // release the sale, and a released sale always has its credit.
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.coachCourseSale.updateMany({
      where: { id: sale.id, status: 'PAID' },
      data: { status: 'TRANSFERRED', processorFeeCents: fee.feeCents, coachPayoutCents: counselorPayoutCents, transferredAt: new Date(), lastTransferError: null },
    })
    if (claimed.count !== 1) return 'deferred' as const
    if (counselorPayoutCents > 0) {
      await creditEarning(tx, {
        userId: coachUserId,
        kind: 'COURSE_EARNING',
        amountCents: counselorPayoutCents,
        sourceRef: `course-sale:${sale.id}`,
        note: 'Course sale released after the refund hold',
      })
    }
    return 'transferred' as const
  })
}

// ---------------------------------------------------------------------------
// 4. Refunds (administrators)
// ---------------------------------------------------------------------------

export async function refundSale(actor: CourseActor, saleId: string, stripeApi: CourseSalesStripe) {
  if (!isCourseModerator(actor.role)) throw new CourseBuilderError(403, 'Only administrators can refund a course purchase.')
  const sale = await prisma.coachCourseSale.findUnique({ where: { id: saleId } })
  if (!sale) throw new CourseBuilderError(404, 'Sale not found.')
  if (sale.status === 'REFUNDED') return { status: 'REFUNDED' as const }
  if (sale.status !== 'PAID' && sale.status !== 'TRANSFERRED') throw new CourseBuilderError(409, 'Only a paid purchase can be refunded.')
  if (!sale.stripePaymentIntentId) throw new CourseBuilderError(409, 'This purchase has no recorded payment to refund.')

  // Money back from the coach's side first, so the platform is never out of
  // pocket. A sale released into the wallet has its earning taken back there
  // (the wallet may go negative; the next earnings repay it). A sale paid out
  // by bank transfer before the wallet existed has that transfer reversed.
  if (sale.status === 'TRANSFERRED' && (sale.coachPayoutCents ?? 0) > 0) {
    if (sale.stripeTransferId) {
      await stripeApi.reverseTransfer(sale.stripeTransferId, { amount: sale.coachPayoutCents as number }, `coach-course-reversal-${sale.id}`)
    } else {
      const counselor = await prisma.counselor.findUnique({ where: { id: sale.counselorId }, select: { userId: true } })
      if (counselor?.userId) {
        await reverseEarning({
          userId: counselor.userId,
          amountCents: sale.coachPayoutCents as number,
          sourceRef: `course-sale:${sale.id}`,
          note: 'Course purchase refunded',
        })
      }
    }
  }
  const refund = await stripeApi.createRefund({ payment_intent: sale.stripePaymentIntentId }, `coach-course-refund-${sale.id}`)
  await prisma.$transaction([
    prisma.coachCourseSale.update({ where: { id: sale.id }, data: { status: 'REFUNDED', refundedAt: new Date(), stripeRefundId: refund.id } }),
    prisma.coachCourseEnrollment.update({ where: { id: sale.enrollmentId }, data: { status: 'REFUNDED' } }),
  ])
  return { status: 'REFUNDED' as const }
}

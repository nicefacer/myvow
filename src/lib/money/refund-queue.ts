/**
 * The refund queue (plan task A2): what is owed back to a buyer, and the
 * Friday run that sends it.
 *
 * The cycle the owner set (decision D5, amendment M5) needs two halves. This
 * is both:
 *
 *   queueRefund   writes the agreed figure down and dates it for a run. Called
 *                 the moment a refund becomes owed -- a buyer accepting a
 *                 seller's counter-offer, a seller accepting the buyer's ask,
 *                 or a named administrator deciding an escalation.
 *   settleRefunds is the first phase of the Friday run. It sends everything
 *                 due, before any seller is paid, and fills the seam
 *                 refund-settlement.ts has held open since the money safety
 *                 core.
 *
 * IT DOES NOT REIMPLEMENT A REFUND. Each surface already has a refund path
 * that has been thought about and tested -- refundEscrow with its split and
 * its processor-fee rules, refundLine for a shop line, refundSale for a course,
 * refundOrder for a coach order, each taking the money back off the seller and
 * recording its own status. This dispatches to them at the right moment. The
 * row is a SCHEDULE, and the schedule is the only new thing here.
 *
 * Partial figures. refundEscrow takes basis points, so counseling -- where the
 * band actually applies -- can settle anywhere in it. The other three paths
 * refund a whole sale, so a partial figure on them is REFUSED AT QUEUE TIME
 * rather than queued and failed on a Friday: never write down money the run
 * cannot send. Plan task B4 adds partial refunds to the gig surfaces, where
 * the band needs them.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { RefundSurface } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { refundRunFor } from '@/lib/money/refund-window'
import { assertSettlementBps } from '@/lib/money/refund-band'
import { sourcesFor, type RefundStatus } from '@/lib/money/refund-state'

const FULL_BPS = 10_000
const REASON_MAX = 300
const DEFAULT_LIMIT = 200

/**
 * Surfaces whose refund path can only refund the whole sale.
 *
 * Counseling takes basis points (refundEscrow) and a coach order now does too
 * (refundOrderPartially, plan task B4) -- between them they are the attended
 * work the band is about. A shop line and a course are goods: the policy
 * settles those at everything or nothing, so a partial figure on them would be
 * a promise the Friday run could not keep.
 */
const WHOLE_SALE_ONLY: readonly RefundSurface[] = ['SHOP_ITEM', 'COURSE_SALE']

export class PartialRefundNotSupportedError extends Error {
  constructor(surface: RefundSurface, refundBps: number) {
    super(
      `A ${refundBps / 100}% refund cannot be sent on ${surface}: that surface refunds a whole sale. ` +
        'Settle it at 100%, or wait for partial refunds on the gig surfaces (plan task B4). ' +
        'Nothing has been queued, deliberately: a figure the Friday run cannot send must not be promised.'
    )
    this.name = 'PartialRefundNotSupportedError'
  }
}

export interface QueueRefundInput {
  surface: RefundSurface
  /** The row on that surface: an escrow, an order item, a course sale, a coach order. */
  surfaceId: string
  buyerUserId: string
  /** Null for a MyVow sale, where there is no seller to bear it. */
  sellerUserId: string | null
  refundBps: number
  /** What the buyer gets back, worked out by the caller from the surface's own figures. */
  refundCents: number
  /** The transaction fee the buyer does not get back (decision D6). */
  retainedFeeCents?: number
  currency?: string
  /** The claim this came out of; a self-service digital refund has none. */
  disputeClaimId?: string | null
  /** When the figure became owed. Defaults to now, and decides which run sends it. */
  agreedAt?: Date
}

/**
 * Writes an agreed refund down and dates it for a run.
 *
 * Idempotent by the shape of the table rather than by a check here: one row per
 * (surface, surfaceId, claim), with a partial unique index covering the
 * no-claim case, so a replayed route or a double-clicked button finds the row
 * it already made. `alreadyQueued` says which happened, because a caller that
 * emails the buyer should not email them twice.
 */
export async function queueRefund(
  input: QueueRefundInput
): Promise<{ refundId: string; dueRunAt: Date; alreadyQueued: boolean }> {
  assertSettlementBps(input.refundBps)
  if (input.refundBps <= 0) {
    throw new Error('A refund of nothing is not a refund; a denied claim queues no money at all.')
  }
  if (input.refundBps !== FULL_BPS && WHOLE_SALE_ONLY.includes(input.surface)) {
    throw new PartialRefundNotSupportedError(input.surface, input.refundBps)
  }
  if (!Number.isInteger(input.refundCents) || input.refundCents <= 0) {
    throw new Error('A queued refund needs the positive whole number of cents the buyer gets back.')
  }

  const agreedAt = input.agreedAt ?? new Date()
  const dueRunAt = refundRunFor(agreedAt)
  const existing = await prisma.refundRequest.findFirst({
    where: { surface: input.surface, surfaceId: input.surfaceId, disputeClaimId: input.disputeClaimId ?? null },
    select: { id: true, dueRunAt: true },
  })
  if (existing) return { refundId: existing.id, dueRunAt: existing.dueRunAt, alreadyQueued: true }

  try {
    const row = await prisma.refundRequest.create({
      data: {
        surface: input.surface,
        surfaceId: input.surfaceId,
        buyerUserId: input.buyerUserId,
        sellerUserId: input.sellerUserId,
        refundBps: input.refundBps,
        refundCents: input.refundCents,
        retainedFeeCents: input.retainedFeeCents ?? 0,
        currency: input.currency ?? 'USD',
        disputeClaimId: input.disputeClaimId ?? null,
        agreedAt,
        dueRunAt,
      },
      select: { id: true, dueRunAt: true },
    })
    return { refundId: row.id, dueRunAt: row.dueRunAt, alreadyQueued: false }
  } catch (error) {
    // Two deliveries at once: one wins the unique index, the other reads the
    // row the winner wrote. Either index can raise this -- the generated one on
    // (surface, surfaceId, claim) or the hand-written partial one for the
    // no-claim case.
    const already = await prisma.refundRequest.findFirst({
      where: { surface: input.surface, surfaceId: input.surfaceId, disputeClaimId: input.disputeClaimId ?? null },
      select: { id: true, dueRunAt: true },
    })
    if (already) return { refundId: already.id, dueRunAt: already.dueRunAt, alreadyQueued: true }
    throw error
  }
}

/**
 * Records a refund that has ALREADY been sent, for the one path that does not
 * wait for a Friday: a digital purchase refunded inside its 7-hour window
 * (resolution R3, src/lib/money/digital-refund.ts).
 *
 * The row is written SENT because that is what happened. It exists so that one
 * table answers "what refunds has this buyer had" whatever route they came
 * from, and so the retained transaction fee is on record for a receipt. Same
 * idempotency as queueRefund, which matters more here: this is the only refund
 * path a buyer can trigger themselves, so a double-clicked button reaches it
 * twice.
 */
export async function recordSentRefund(
  input: QueueRefundInput & { sentAt: Date; gatewayRefundRef?: string | null }
): Promise<{ refundId: string; alreadyRecorded: boolean }> {
  assertSettlementBps(input.refundBps)
  if (input.refundBps <= 0) throw new Error('A refund of nothing is not a refund.')
  if (!Number.isInteger(input.refundCents) || input.refundCents < 0) {
    throw new Error('A recorded refund needs the whole number of cents the buyer got back.')
  }

  const where = {
    surface: input.surface,
    surfaceId: input.surfaceId,
    disputeClaimId: input.disputeClaimId ?? null,
  }
  const existing = await prisma.refundRequest.findFirst({ where, select: { id: true } })
  if (existing) return { refundId: existing.id, alreadyRecorded: true }

  try {
    const row = await prisma.refundRequest.create({
      data: {
        ...where,
        buyerUserId: input.buyerUserId,
        sellerUserId: input.sellerUserId,
        refundBps: input.refundBps,
        refundCents: input.refundCents,
        retainedFeeCents: input.retainedFeeCents ?? 0,
        currency: input.currency ?? 'USD',
        status: 'SENT',
        agreedAt: input.agreedAt ?? input.sentAt,
        // It was sent in the same breath as it was agreed, so the run it was
        // "due" in is the moment it happened. Nothing reads it for a SENT row,
        // and leaving it null would make the column nullable for one case.
        dueRunAt: input.sentAt,
        sentAt: input.sentAt,
        gatewayRefundRef: input.gatewayRefundRef ?? null,
        attempts: 1,
      },
      select: { id: true },
    })
    return { refundId: row.id, alreadyRecorded: false }
  } catch (error) {
    const already = await prisma.refundRequest.findFirst({ where, select: { id: true } })
    if (already) return { refundId: already.id, alreadyRecorded: true }
    throw error
  }
}

/** The surface refund paths, injected so a test never reaches Stripe. */
export interface RefundSenders {
  escrow(input: { escrowId: string; refundBps: number }): Promise<{ ref: string | null }>
  shopItem(input: { orderItemId: string }): Promise<{ ref: string | null }>
  courseSale(input: { saleId: string }): Promise<{ ref: string | null }>
  coachOrder(input: { orderId: string; refundBps: number }): Promise<{ ref: string | null }>
}

/**
 * Sends every refund that is due, oldest first, and returns how many were sent.
 *
 * Two phases, mirroring the payout half of the run:
 *
 *   BATCH. One conditional updateMany moves everything due (AGREED, or FAILED
 *   from an earlier run) to QUEUED. A row left QUEUED by a run that died is
 *   picked up again here without a state change, which is what makes a crash
 *   mid-run recoverable.
 *
 *   SEND. One transaction per row: claim QUEUED -> SENT with the source
 *   statuses from the table, check `count`, then call the surface's own refund
 *   path. The claim is the lock, exactly as it is for a payout, so two runs
 *   cannot both refund. A path that throws rolls the claim back; a definite
 *   refusal is then recorded FAILED with its reason and the next run tries
 *   again, because the buyer is still owed the money.
 *
 * The surface paths are themselves idempotent -- each returns its REFUNDED
 * state rather than refunding twice -- which is the second line of defence
 * behind the claim.
 */
export async function settleRefunds(
  now: Date,
  senders: RefundSenders,
  opts: { limit?: number } = {}
): Promise<number> {
  const limit = opts.limit ?? DEFAULT_LIMIT

  await prisma.refundRequest.updateMany({
    where: { status: { in: sourcesFor('QUEUED', 'SYSTEM') }, dueRunAt: { lte: now } },
    data: { status: 'QUEUED' },
  })

  const due = await prisma.refundRequest.findMany({
    where: { status: 'QUEUED' },
    orderBy: [{ dueRunAt: 'asc' }, { id: 'asc' }],
    take: limit,
    select: {
      id: true,
      surface: true,
      surfaceId: true,
      refundBps: true,
      refundCents: true,
      buyerUserId: true,
      sellerUserId: true,
    },
  })

  let sent = 0
  for (const row of due) {
    if (!(await sendOne(row, senders, now))) continue
    sent += 1
    // Both sides are told the money actually moved. A shop line is the one
    // exception: refundLine already tells its buyer, and two notices for one
    // refund reads like two refunds.
    if (row.surface !== 'SHOP_ITEM') {
      const { tellPartiesRefundSent } = await import('@/lib/disputes/notices')
      await tellPartiesRefundSent({
        buyerUserId: row.buyerUserId,
        sellerUserId: row.sellerUserId,
        refundCents: row.refundCents,
      })
    }
  }
  if (sent > 0) console.info('[money] friday run settled refunds', { sent, considered: due.length })
  return sent
}

type DueRow = {
  id: string
  surface: RefundSurface
  surfaceId: string
  refundBps: number
  refundCents: number
  buyerUserId: string
  sellerUserId: string | null
}

async function sendOne(row: DueRow, senders: RefundSenders, now: Date): Promise<boolean> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        const claim = await tx.refundRequest.updateMany({
          where: { id: row.id, status: { in: sourcesFor('SENT', 'SYSTEM') as RefundStatus[] } },
          data: { status: 'SENT', sentAt: now, attempts: { increment: 1 } },
        })
        if (claim.count === 0) return false

        const { ref } = await send(row, senders)
        if (ref) await tx.refundRequest.update({ where: { id: row.id }, data: { gatewayRefundRef: ref } })
        return true
      },
      { timeout: 120_000 }
    )
  } catch (error) {
    await recordFailure(row.id, error, now)
    return false
  }
}

function send(row: DueRow, senders: RefundSenders): Promise<{ ref: string | null }> {
  switch (row.surface) {
    case 'ESCROW':
      return senders.escrow({ escrowId: row.surfaceId, refundBps: row.refundBps })
    case 'SHOP_ITEM':
      return senders.shopItem({ orderItemId: row.surfaceId })
    case 'COURSE_SALE':
      return senders.courseSale({ saleId: row.surfaceId })
    case 'COACH_ORDER':
      return senders.coachOrder({ orderId: row.surfaceId, refundBps: row.refundBps })
  }
}

/**
 * The refund did not go out. The claim has rolled back, so the row is QUEUED
 * again; this records why and moves it to FAILED, from which the next run
 * re-queues it. The money is still owed, so FAILED is a waypoint and not an
 * ending -- only an administrator's cancellation ends a refund unsent.
 */
async function recordFailure(refundId: string, error: unknown, now: Date): Promise<void> {
  const reason = (error instanceof Error ? error.message : 'the refund could not be sent').slice(0, REASON_MAX)
  console.error('[money] friday run could not send a refund; it will be tried again', { refundId, reason })
  try {
    await prisma.refundRequest.updateMany({
      where: { id: refundId, status: { in: sourcesFor('FAILED', 'SYSTEM') as RefundStatus[] } },
      data: { status: 'FAILED', failureReason: reason, attempts: { increment: 1 } },
    })
  } catch (writeError) {
    // The row stays QUEUED, which the next run retries anyway. Said loudly
    // because a refund nobody can record is a refund nobody can see.
    console.error('[money] the refund failure could not be recorded', { refundId, writeError })
  }
  void now
}

/**
 * An administrator stops a queued refund, with a reason and their name.
 *
 * The one way a refund ends without being sent, and deliberately a person's
 * decision: the alternative is money that was promised to a buyer quietly
 * disappearing from the queue.
 */
export async function cancelRefund(input: {
  refundId: string
  adminUserId: string
  reason: string
  now?: Date
}): Promise<boolean> {
  const reason = input.reason.trim()
  if (reason.length < 10) throw new Error('Cancelling a refund needs a reason of at least 10 characters.')
  if (reason.length > REASON_MAX) throw new Error(`A cancellation reason is at most ${REASON_MAX} characters.`)
  const moved = await prisma.refundRequest.updateMany({
    where: { id: input.refundId, status: { in: sourcesFor('CANCELLED', 'ADMIN') as RefundStatus[] } },
    data: {
      status: 'CANCELLED',
      failureReason: reason,
      cancelledByUserId: input.adminUserId,
      cancelledAt: input.now ?? new Date(),
    },
  })
  return moved.count === 1
}

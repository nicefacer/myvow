/**
 * Chargebacks on every surface (spec A2, Review Focus 4).
 *
 * The owner's rule is the whole design: WHOEVER THE MONEY CAME FROM BEARS THE
 * CHARGEBACK. A card dispute against a seller's sale (a shop line, a course, a
 * coach product order) is a negative CHARGEBACK entry on that seller's wallet,
 * applied in full even past zero and repaid by their next earnings -- the same
 * way a refund of released money already works (reverseEarning). A dispute
 * against a MyVow sale (physical goods, subscriptions, passes) is MyVow's and
 * writes no seller entry. This is consistent with refunds, which also take back
 * only what the seller was credited and leave the platform's take and fees to
 * MyVow.
 *
 * What a seller bears is what they were credited for the sale:
 *   - shop: the product price of each of their lines, less what was already
 *     refunded on the line, so a refunded sale is never charged twice;
 *   - course / coach product: the share the wallet was credited (or, for a
 *     sale not yet released, the share it is going to be credited, so the later
 *     release nets to nothing instead of paying out a disputed sale). A refunded
 *     sale owes nothing more.
 * and never more than the dispute is for.
 *
 * Idempotent per dispute, by the ledger's unique index on (sourceRef, kind)
 * with sourceRef "chargeback:<disputeId>" -- nothing here guards a replay by
 * hand. A shop order with several sellers needs one entry per seller, so those
 * (and only those) append ":<sellerUserId>"; that is decided by the order's
 * lines, which never change after payment, so a replay always derives the same
 * references.
 *
 * Counseling escrow keeps its own state machine: a released or partially
 * refunded escrow moves to CHARGED_BACK, exactly as before.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { transitionEscrow } from '@/lib/escrow/ledger'
import { productPayoutCents } from '@/lib/coach-products/orders'
import { walletLockKey } from '@/lib/wallet/lock'

export type ChargebackInput = {
  paymentIntentId: string | null
  chargeId: string | null
  amountCents: number
  disputeId: string
}

export type ChargebackSurface = 'escrow' | 'shop' | 'course' | 'coach-product' | 'platform'

/** What a seller is debited, and the credit it cancels. */
type Debit = {
  sellerUserId: string
  amountCents: number
  sourceRef: string
  /** The credit this cancels, if known: while it is still pending the debit matures with it. */
  maturesWith: Date | null
  note: string
}

type Found = { surface: Exclude<ChargebackSurface, 'escrow'>; debits: Debit[] }

/** Escrow states a chargeback can arrive in: money released, partly returned, or already recorded as charged back. */
const ESCROW_STATES = ['RELEASED', 'PARTIALLY_REFUNDED', 'CHARGED_BACK'] as const

function chargebackRef(disputeId: string): string {
  return `chargeback:${disputeId}`
}

/** Scales shares down, never up, so together they do not exceed what the dispute is for. */
function capToDispute(shares: number[], disputeCents: number): number[] {
  const total = shares.reduce((sum, s) => sum + s, 0)
  if (total <= disputeCents) return shares
  return shares.map((s) => Math.floor((s * disputeCents) / total))
}

export async function recordChargeback(
  input: ChargebackInput,
  now: Date = new Date()
): Promise<{ matched: ChargebackSurface | null }> {
  if (!input.disputeId) throw new Error('A chargeback needs the dispute it belongs to.')
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error(`A chargeback amount must be a positive whole number of cents (dispute ${input.disputeId}).`)
  }
  const refs = [input.paymentIntentId, input.chargeId].filter((r): r is string => typeof r === 'string' && r.length > 0)
  if (refs.length === 0) return { matched: null }

  // 1. Counseling escrow. The status transition is a no-op when it already
  // happened, so a replay changes nothing and still reports the match.
  const escrow = await prisma.escrowTransaction.findFirst({
    where: { status: { in: [...ESCROW_STATES] }, gatewayPaymentRef: { in: refs } },
    select: { id: true },
  })
  if (escrow) {
    await transitionEscrow({ escrowId: escrow.id, to: 'CHARGED_BACK', action: 'CHARGEBACK_RECEIVED', actorClass: 'SYSTEM' })
    return { matched: 'escrow' }
  }

  // Shop orders, course sales and coach product orders are all keyed by the
  // payment intent only.
  const paymentIntentId = input.paymentIntentId
  if (!paymentIntentId) return { matched: null }

  const found =
    (await shopOrderChargeback(paymentIntentId, input.amountCents, input.disputeId)) ??
    (await courseSaleChargeback(paymentIntentId, input.amountCents, input.disputeId)) ??
    (await coachProductChargeback(paymentIntentId, input.amountCents, input.disputeId))
  if (!found) return { matched: null }

  await debitSellers(found.debits, now)
  console.info('[chargeback] recorded', { surface: found.surface, disputeId: input.disputeId, sellersOwing: found.debits.filter((d) => d.amountCents > 0).length })
  return { matched: found.surface }
}

/**
 * A shop order: each seller's lines are debited their unrefunded product
 * price. An order with no seller line is MyVow's own sale ('platform').
 */
async function shopOrderChargeback(paymentIntentId: string, disputeCents: number, disputeId: string): Promise<Found | null> {
  const order = await prisma.order.findFirst({
    where: { transactionId: paymentIntentId },
    select: { items: { select: { id: true, sellerUserId: true, unitPriceCents: true, quantity: true, refundedCents: true } } },
  })
  if (!order) return null

  // Lines that were ever credited to a seller (the same test creditSales uses).
  const sold = order.items.filter((i) => i.sellerUserId !== null && i.unitPriceCents !== null)
  const sellers = [...new Set(sold.map((i) => i.sellerUserId as string))].sort()
  if (sellers.length === 0) return { surface: 'platform', debits: [] }

  const credits = await prisma.shopSellerLedgerEntry.findMany({
    where: { kind: 'SALE', orderItemId: { in: sold.map((i) => i.id) } },
    select: { orderItemId: true, availableAt: true },
  })
  const availableAtOf = new Map(credits.map((c) => [c.orderItemId, c.availableAt]))

  const owed = sellers.map((sellerUserId) => {
    const lines = sold.filter((i) => i.sellerUserId === sellerUserId)
    const cents = lines.reduce((sum, i) => sum + Math.max(0, (i.unitPriceCents as number) * i.quantity - i.refundedCents), 0)
    const dates = lines.map((i) => availableAtOf.get(i.id)).filter((d): d is Date => d instanceof Date)
    const maturesWith = dates.length > 0 ? new Date(Math.max(...dates.map((d) => d.getTime()))) : null
    return { sellerUserId, cents, maturesWith }
  })
  const capped = capToDispute(
    owed.map((o) => o.cents),
    disputeCents
  )
  return {
    surface: 'shop',
    debits: owed.map((o, k) => ({
      sellerUserId: o.sellerUserId,
      amountCents: capped[k],
      // One seller keeps the plain reference. Several need one each; the lines
      // that decide this never change after payment, so a replay agrees.
      sourceRef: sellers.length === 1 ? chargebackRef(disputeId) : `${chargebackRef(disputeId)}:${o.sellerUserId}`,
      maturesWith: o.maturesWith,
      note: 'Card dispute on a shop sale',
    })),
  }
}

/**
 * A course sale. What the coach bears is the share the wallet was credited
 * (paid out by bank transfer before the wallet existed, that same amount left
 * their account, so it is debited the same way), or for a sale still waiting
 * for its release the share it will be credited, so that release nets out. A
 * refunded sale already had its share taken back.
 *
 * This does not reuse takeBackCoachShare (src/lib/course-builder/sales.ts),
 * which is a refund's reversal: it is private, writes EARNING_REVERSAL keyed by
 * the sale rather than the dispute, moves the whole share, reverses a Stripe
 * transfer, and does nothing for a sale that is not released yet. None of that
 * is what a chargeback wants.
 */
async function courseSaleChargeback(paymentIntentId: string, disputeCents: number, disputeId: string): Promise<Found | null> {
  const sale = await prisma.coachCourseSale.findUnique({
    where: { stripePaymentIntentId: paymentIntentId },
    select: { id: true, status: true, counselorId: true, grossCents: true, platformTakeCents: true, coachPayoutCents: true },
  })
  if (!sale) return null
  let owedCents = 0
  if (sale.status === 'TRANSFERRED') owedCents = sale.coachPayoutCents ?? 0
  else if (sale.status === 'PAID') owedCents = sale.grossCents - sale.platformTakeCents
  return sellerSaleChargeback({
    surface: 'course',
    saleRef: `course-sale:${sale.id}`,
    creditKind: 'COURSE_EARNING',
    counselorId: sale.counselorId,
    owedCents,
    disputeCents,
    disputeId,
    note: 'Card dispute on a course sale',
  })
}

/** A coach product order, on the same terms as a course sale. */
async function coachProductChargeback(paymentIntentId: string, disputeCents: number, disputeId: string): Promise<Found | null> {
  const order = await prisma.coachProductOrder.findUnique({
    where: { stripePaymentIntentId: paymentIntentId },
    select: { id: true, status: true, counselorId: true, grossCents: true, platformTakeCents: true, coachPayoutCents: true, transferredAt: true },
  })
  if (!order) return null
  let owedCents = 0
  if (order.status !== 'REFUNDED' && order.status !== 'CANCELLED' && order.status !== 'PENDING') {
    // Released: what the wallet was credited. Not yet: the share before the
    // processor fee, which is the most the release can credit.
    owedCents = order.transferredAt ? order.coachPayoutCents ?? 0 : productPayoutCents(order, 0)
  }
  return sellerSaleChargeback({
    surface: 'coach-product',
    saleRef: `coach-order:${order.id}`,
    creditKind: 'SERVICE_EARNING',
    counselorId: order.counselorId,
    owedCents,
    disputeCents,
    disputeId,
    note: 'Card dispute on a service order',
  })
}

async function sellerSaleChargeback(args: {
  surface: 'course' | 'coach-product'
  saleRef: string
  creditKind: 'COURSE_EARNING' | 'SERVICE_EARNING'
  counselorId: string
  owedCents: number
  disputeCents: number
  disputeId: string
  note: string
}): Promise<Found> {
  if (args.owedCents <= 0) return { surface: args.surface, debits: [] }
  const counselor = await prisma.counselor.findUnique({ where: { id: args.counselorId }, select: { userId: true } })
  if (!counselor?.userId) {
    // The sale is matched but there is no wallet to take it from. Loud, because
    // this is money MyVow is bearing that the owner's rule says is the coach's.
    console.error('[chargeback] the selling coach has no MyVow account to debit', {
      surface: args.surface,
      saleRef: args.saleRef,
      disputeId: args.disputeId,
    })
    return { surface: args.surface, debits: [] }
  }
  const credit = await prisma.shopSellerLedgerEntry.findUnique({
    where: { sourceRef_kind: { sourceRef: args.saleRef, kind: args.creditKind } },
    select: { availableAt: true },
  })
  return {
    surface: args.surface,
    debits: [
      {
        sellerUserId: counselor.userId,
        amountCents: Math.min(args.owedCents, args.disputeCents),
        sourceRef: chargebackRef(args.disputeId),
        maturesWith: credit?.availableAt ?? null,
        note: args.note,
      },
    ],
  }
}

/**
 * Appends the debits. A debit is applied in full even past zero, like an admin
 * debit: the wallet goes negative and the next earnings repay it. Replay-safe by
 * the unique index on (sourceRef, kind): a second delivery inserts nothing, and
 * neither does a concurrent one. A debit of money still inside its clearing
 * window matures with the credit it cancels, so the two net to zero at once
 * instead of leaving a phantom negative balance beside a pending credit.
 */
async function debitSellers(debits: Debit[], now: Date): Promise<void> {
  const owing = debits.filter((d) => d.amountCents > 0)
  if (owing.length === 0) return
  await prisma.$transaction(async (tx) => {
    // The one lock every movement of a wallet takes, in a fixed order so two
    // disputes touching the same sellers cannot deadlock.
    for (const userId of [...new Set(owing.map((d) => d.sellerUserId))].sort()) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${walletLockKey(userId)}))`
    }
    await tx.shopSellerLedgerEntry.createMany({
      data: owing.map((d) => ({
        sellerUserId: d.sellerUserId,
        kind: 'CHARGEBACK' as const,
        amountCents: -d.amountCents,
        walletKind: 'FIAT' as const,
        sourceRef: d.sourceRef,
        note: d.note.slice(0, 300),
        availableAt: d.maturesWith && d.maturesWith > now ? d.maturesWith : now,
      })),
      skipDuplicates: true,
    })
  })
}

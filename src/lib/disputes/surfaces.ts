/**
 * One adapter per surface, so the dispute pipeline does not have to know how
 * four different purchases work (plan task B4; decisions D10 and D11).
 *
 * The pipeline was built for counseling and keyed to an escrow. Extending it
 * rather than building a second one is the owner's standing rule, and it is
 * also the only way the admin queue, the band, the deadlines and the thread
 * stay identical across surfaces -- a buyer disputing a course should meet the
 * same rules as a buyer disputing a session.
 *
 * Each adapter answers five questions:
 *
 *   WHO are the two parties. A buyer, and a seller who may be MyVow itself (a
 *   shop line with no seller), in which case there is nobody to negotiate with.
 *   WHAT the money is: the gross the buyer paid and what a given percentage of
 *   it returns.
 *   WHETHER a claim may be filed now -- paid, delivered, inside the window, not
 *   already refunded, not already claimed.
 *   HOW to freeze it. This is the part that differs most, because each surface
 *   releases money its own way, and decision D5 requires the disputed amount to
 *   leave the payable balance the moment a claim is filed.
 *   WHETHER the two parties settle it themselves. Resolution R4: the shop goes
 *   straight to staff, because MyVow is the seller on most shop lines and
 *   "negotiate with the seller" would mean negotiating with us.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { RefundSurface } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { canFileClaim } from '@/lib/escrow/claims'
import type { EscrowStatusName } from '@/lib/escrow/state'

/** How long after delivery a buyer may still file on a non-counseling surface. */
export function claimWindowDays(env: NodeJS.ProcessEnv = process.env): number {
  const v = Number.parseInt(env.MONEY_CLAIM_WINDOW_DAYS ?? '', 10)
  // 14 days by default: long enough to notice a shortfall in work you have
  // just received, short enough that a seller's money is not hostage for a
  // month. Range 1 to 90.
  if (!Number.isInteger(v) || v < 1 || v > 90) return 14
  if ((env.MONEY_CLAIM_WINDOW_DAYS ?? '').trim() !== String(v)) return 14
  return v
}

const DAY_MS = 86_400_000

export type SurfaceFacts = {
  surface: RefundSurface
  surfaceId: string
  buyerUserId: string | null
  /** Null means MyVow sold it, so there is no seller to settle with. */
  sellerUserId: string | null
  grossCents: number
  currency: string
  /** What the buyer does not get back on a full refund (decision D6). */
  retainedFeeCents: number
  /** Non-null when a card dispute has already taken the money. */
  frozenByChargebackAt: Date | null
  /** Non-null when a claim on this purchase is already open or has been. */
  disputedAt: Date | null
  alreadyRefunded: boolean
  /** Whether the purchase is in a state a claim can be filed against. */
  claimable: boolean
  /** Why not, when it is not. */
  reason: string | null
}

export type SurfaceAdapter = {
  surface: RefundSurface
  /**
   * Whether the buyer and the seller settle it between themselves first. False
   * for the shop (resolution R4), where a claim goes straight to staff.
   */
  partyStage: boolean
  facts(surfaceId: string, now: Date): Promise<SurfaceFacts | null>
  /**
   * The rows on this surface that this person bought or sold.
   *
   * This exists so a claim list can be found from the PERSON's purchases
   * rather than by reading claims and asking who each one belongs to. The
   * second way needs a bound on how many claims it reads, and any such bound
   * eventually hides somebody's own dispute behind other people's newer ones.
   */
  mine(userId: string): Promise<{ asBuyer: string[]; asSeller: string[] }>
  /** What a refund of `bps` returns to the buyer, in cents. */
  refundCents(facts: SurfaceFacts, bps: number): number
  /** Stop the money moving. Called as the claim is filed. */
  freeze(surfaceId: string, now: Date): Promise<void>
  /** Let it move again, because the claim ended with nothing owed. */
  unfreeze(surfaceId: string, now: Date): Promise<void>
}

const BPS = 10_000
const share = (gross: number, bps: number) => Math.floor((gross * bps) / BPS)

/**
 * How many of one person's rows on one surface a claim list will consider.
 *
 * Per person rather than per platform, which is the point: the busiest coach
 * on MyVow is nowhere near this, while a global cap of any size would start
 * hiding ordinary people's disputes the week the platform got busy.
 */
const MINE_CAP = 2_000

const ids = (rows: { id: string }[]) => rows.map((r) => r.id)

/**
 * Counseling. The escrow's own state machine is the freeze: DISPUTED with the
 * release window cleared, which both release paths respect.
 */
const escrowAdapter: SurfaceAdapter = {
  surface: 'ESCROW',
  partyStage: true,
  async facts(escrowId, now) {
    const escrow = await prisma.escrowTransaction.findUnique({
      where: { id: escrowId },
      select: {
        id: true,
        status: true,
        autoReleaseAt: true,
        subjectId: true,
        counselorId: true,
        grossAmountSourceCents: true,
        sourceCurrency: true,
        refundedCents: true,
        chargebackAt: true,
        disputeClaim: { select: { id: true, createdAt: true } },
      },
    })
    if (!escrow) return null
    const [buyer, counselor] = await Promise.all([
      prisma.user.findFirst({ where: { subjectId: escrow.subjectId }, select: { id: true } }),
      prisma.counselor.findUnique({ where: { id: escrow.counselorId }, select: { userId: true } }),
    ])
    const open = canFileClaim(
      { status: escrow.status as EscrowStatusName, autoReleaseAt: escrow.autoReleaseAt },
      now
    )
    return {
      surface: 'ESCROW',
      surfaceId: escrow.id,
      buyerUserId: buyer?.id ?? null,
      sellerUserId: counselor?.userId ?? null,
      grossCents: escrow.grossAmountSourceCents,
      currency: escrow.sourceCurrency,
      // A counseling price has MyVow's commission inside it rather than a fee
      // added on top, so there is nothing separate to keep back.
      retainedFeeCents: 0,
      frozenByChargebackAt: escrow.chargebackAt,
      disputedAt: escrow.disputeClaim?.createdAt ?? null,
      alreadyRefunded: escrow.refundedCents > 0,
      claimable: open && !escrow.disputeClaim,
      reason: escrow.disputeClaim
        ? 'There is already a claim on this session.'
        : open
          ? null
          : 'This session is outside the window for raising a concern.',
    }
  },
  async mine(userId) {
    // A session names its client by subjectId, not by user id (the subject
    // decoupling), so the buyer side goes through the user's own subject.
    const [me, counselor] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { subjectId: true } }),
      prisma.counselor.findUnique({ where: { userId }, select: { id: true } }),
    ])
    const [bought, sold] = await Promise.all([
      me?.subjectId
        ? prisma.escrowTransaction.findMany({
            where: { subjectId: me.subjectId },
            select: { id: true },
            take: MINE_CAP,
          })
        : [],
      counselor
        ? prisma.escrowTransaction.findMany({
            where: { counselorId: counselor.id },
            select: { id: true },
            take: MINE_CAP,
          })
        : [],
    ])
    return { asBuyer: ids(bought), asSeller: ids(sold) }
  },
  refundCents: (f, bps) => share(f.grossCents, bps),
  async freeze(escrowId) {
    const { transitionEscrow } = await import('@/lib/escrow/ledger')
    // Clearing autoReleaseAt is the freeze. Without it a claim filed at hour 71
    // would be overtaken and the money gone before anyone read it.
    await transitionEscrow({
      escrowId,
      to: 'DISPUTED',
      action: 'CLIENT_DISPUTE',
      actorClass: 'CLIENT',
      data: { autoReleaseAt: null },
    })
  },
  async unfreeze(escrowId, now) {
    const { transitionEscrow, CLIENT_WINDOW_HOURS } = await import('@/lib/escrow/ledger')
    await transitionEscrow({
      escrowId,
      to: 'HELD',
      action: 'CLAIM_CLOSED_NO_REFUND',
      actorClass: 'SYSTEM',
      data: { autoReleaseAt: new Date(now.getTime() + CLIENT_WINDOW_HOURS * 3_600_000) },
    })
  },
}

/** A coach's gig or service order. The hourly sweep is what has to be stopped. */
const coachOrderAdapter: SurfaceAdapter = {
  surface: 'COACH_ORDER',
  partyStage: true,
  async facts(orderId, now) {
    const order = await prisma.coachProductOrder.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        status: true,
        buyerUserId: true,
        counselorId: true,
        grossCents: true,
        taxCents: true,
        currency: true,
        deliveredAt: true,
        acceptedAt: true,
        paidAt: true,
        refundedAt: true,
        disputedAt: true,
      },
    })
    if (!order) return null
    const counselor = await prisma.counselor.findUnique({
      where: { id: order.counselorId },
      select: { userId: true },
    })
    const started = order.deliveredAt ?? order.acceptedAt ?? order.paidAt
    const insideWindow = started !== null && now.getTime() - started.getTime() <= claimWindowDays() * DAY_MS
    const payable = ['PAID', 'DELIVERING', 'DELIVERED', 'ACCEPTED'].includes(order.status)
    return {
      surface: 'COACH_ORDER',
      surfaceId: order.id,
      buyerUserId: order.buyerUserId,
      sellerUserId: counselor?.userId ?? null,
      // The buyer paid the price plus the tax, and a refund returns both.
      grossCents: order.grossCents + order.taxCents,
      currency: order.currency,
      retainedFeeCents: 0,
      frozenByChargebackAt: null,
      disputedAt: order.disputedAt,
      alreadyRefunded: order.refundedAt !== null,
      claimable: payable && insideWindow && order.disputedAt === null && order.refundedAt === null,
      reason: order.refundedAt
        ? 'This order has already been refunded.'
        : order.disputedAt
          ? 'There is already a claim on this order.'
          : !payable
            ? 'This order is not in a state that can be disputed.'
            : insideWindow
              ? null
              : `A claim has to be raised within ${claimWindowDays()} days of delivery.`,
    }
  },
  async mine(userId) {
    const counselor = await prisma.counselor.findUnique({ where: { userId }, select: { id: true } })
    const [bought, sold] = await Promise.all([
      prisma.coachProductOrder.findMany({ where: { buyerUserId: userId }, select: { id: true }, take: MINE_CAP }),
      counselor
        ? prisma.coachProductOrder.findMany({
            where: { counselorId: counselor.id },
            select: { id: true },
            take: MINE_CAP,
          })
        : [],
    ])
    return { asBuyer: ids(bought), asSeller: ids(sold) }
  },
  refundCents: (f, bps) => share(f.grossCents, bps),
  async freeze(orderId, now) {
    // The sweep neither auto-accepts nor pays an order with this set, so the
    // money stays MyVow's to refund while the two of them settle.
    await prisma.coachProductOrder.updateMany({
      where: { id: orderId, disputedAt: null },
      data: { disputedAt: now },
    })
  },
  async unfreeze(orderId) {
    await prisma.coachProductOrder.updateMany({ where: { id: orderId }, data: { disputedAt: null } })
  },
}

/** A course purchase. Digital, so most claims are the 7-hour refund instead. */
const courseSaleAdapter: SurfaceAdapter = {
  surface: 'COURSE_SALE',
  partyStage: true,
  async facts(saleId, now) {
    const sale = await prisma.coachCourseSale.findUnique({
      where: { id: saleId },
      select: {
        id: true,
        status: true,
        buyerUserId: true,
        counselorId: true,
        grossCents: true,
        currency: true,
        paidAt: true,
        createdAt: true,
        refundedAt: true,
        disputedAt: true,
      },
    })
    if (!sale) return null
    const counselor = await prisma.counselor.findUnique({
      where: { id: sale.counselorId },
      select: { userId: true },
    })
    const bought = sale.paidAt ?? sale.createdAt
    const insideWindow = now.getTime() - bought.getTime() <= claimWindowDays() * DAY_MS
    const payable = sale.status === 'PAID' || sale.status === 'TRANSFERRED'
    return {
      surface: 'COURSE_SALE',
      surfaceId: sale.id,
      buyerUserId: sale.buyerUserId,
      sellerUserId: counselor?.userId ?? null,
      grossCents: sale.grossCents,
      currency: sale.currency,
      retainedFeeCents: 0,
      frozenByChargebackAt: null,
      disputedAt: sale.disputedAt,
      alreadyRefunded: sale.refundedAt !== null,
      claimable: payable && insideWindow && sale.disputedAt === null && sale.refundedAt === null,
      reason: sale.refundedAt
        ? 'This purchase has already been refunded.'
        : sale.disputedAt
          ? 'There is already a claim on this purchase.'
          : !payable
            ? 'This purchase is not in a state that can be disputed.'
            : insideWindow
              ? null
              : `A claim has to be raised within ${claimWindowDays()} days of purchase.`,
    }
  },
  async mine(userId) {
    const counselor = await prisma.counselor.findUnique({ where: { userId }, select: { id: true } })
    const [bought, sold] = await Promise.all([
      prisma.coachCourseSale.findMany({ where: { buyerUserId: userId }, select: { id: true }, take: MINE_CAP }),
      counselor
        ? prisma.coachCourseSale.findMany({
            where: { counselorId: counselor.id },
            select: { id: true },
            take: MINE_CAP,
          })
        : [],
    ])
    return { asBuyer: ids(bought), asSeller: ids(sold) }
  },
  refundCents: (f, bps) => share(f.grossCents, bps),
  async freeze(saleId, now) {
    // settleDueCourseSales skips a disputed sale, so the coach is not credited
    // while the claim is open.
    await prisma.coachCourseSale.updateMany({
      where: { id: saleId, disputedAt: null },
      data: { disputedAt: now },
    })
  },
  async unfreeze(saleId) {
    await prisma.coachCourseSale.updateMany({ where: { id: saleId }, data: { disputedAt: null } })
  },
}

/**
 * A shop line. No party stage (resolution R4): MyVow is the seller on most
 * shop lines, and a buyer "settling with the seller" would be settling with
 * us, which is a support request wearing a negotiation's clothes.
 */
const shopItemAdapter: SurfaceAdapter = {
  surface: 'SHOP_ITEM',
  partyStage: false,
  async facts(orderItemId, now) {
    const item = await prisma.orderItem.findUnique({
      where: { id: orderItemId },
      select: {
        id: true,
        quantity: true,
        unitPriceCents: true,
        adminFeeCents: true,
        taxCents: true,
        refundedAt: true,
        disputedAt: true,
        sellerUserId: true,
        order: {
          select: {
            userId: true,
            paidAt: true,
            createdAt: true,
            paymentStatus: true,
            processingFeeCents: true,
            items: { select: { unitPriceCents: true, quantity: true } },
          },
        },
      },
    })
    if (!item) return null
    const bought = item.order.paidAt ?? item.order.createdAt
    const insideWindow = now.getTime() - bought.getTime() <= claimWindowDays() * DAY_MS
    const lineCents = (item.unitPriceCents ?? 0) * item.quantity
    const basketCents = item.order.items.reduce((sum, l) => sum + (l.unitPriceCents ?? 0) * l.quantity, 0)
    const processing = item.order.processingFeeCents ?? 0
    return {
      surface: 'SHOP_ITEM',
      surfaceId: item.id,
      buyerUserId: item.order.userId,
      sellerUserId: item.sellerUserId,
      // The line and its tax: what refundLine actually returns.
      grossCents: lineCents + Math.max(0, item.taxCents),
      currency: 'USD',
      // The line's own frozen admin fee plus its share of the basket's
      // processor fee, which is what a full refund keeps back.
      retainedFeeCents:
        item.adminFeeCents + (basketCents > 0 ? Math.floor((processing * lineCents) / basketCents) : 0),
      frozenByChargebackAt: null,
      disputedAt: item.disputedAt,
      alreadyRefunded: item.refundedAt !== null,
      claimable:
        item.order.paymentStatus === 'PAID' &&
        insideWindow &&
        item.disputedAt === null &&
        item.refundedAt === null,
      reason: item.refundedAt
        ? 'This line has already been refunded.'
        : item.disputedAt
          ? 'There is already a claim on this line.'
          : item.order.paymentStatus !== 'PAID'
            ? 'This order has not been paid.'
            : insideWindow
              ? null
              : `A claim has to be raised within ${claimWindowDays()} days of the order.`,
    }
  },
  async mine(userId) {
    // MyVow is the seller on its own lines, so sellerUserId is null there and
    // those claims correctly appear on nobody's seller list.
    const [bought, sold] = await Promise.all([
      prisma.orderItem.findMany({ where: { order: { userId } }, select: { id: true }, take: MINE_CAP }),
      prisma.orderItem.findMany({ where: { sellerUserId: userId }, select: { id: true }, take: MINE_CAP }),
    ])
    return { asBuyer: ids(bought), asSeller: ids(sold) }
  },
  refundCents: (f, bps) => share(f.grossCents, bps),
  async freeze(orderItemId, now) {
    // The ledger is append-only, so the freeze is a HOLD the withdrawal path
    // reads (src/lib/shop/ledger.ts disputedHoldCents) rather than an edit to
    // the credit this line wrote.
    await prisma.orderItem.updateMany({
      where: { id: orderItemId, disputedAt: null },
      data: { disputedAt: now },
    })
  },
  async unfreeze(orderItemId) {
    await prisma.orderItem.updateMany({ where: { id: orderItemId }, data: { disputedAt: null } })
  },
}

const ADAPTERS: Record<RefundSurface, SurfaceAdapter> = {
  ESCROW: escrowAdapter,
  COACH_ORDER: coachOrderAdapter,
  COURSE_SALE: courseSaleAdapter,
  SHOP_ITEM: shopItemAdapter,
}

export function adapterFor(surface: RefundSurface): SurfaceAdapter {
  return ADAPTERS[surface]
}

/**
 * The two parties on a claim, whatever it is about.
 *
 * Five places need this and each used to reach through the escrow relation,
 * which only counseling claims have. One resolver means a claim on a course or
 * a shop line is authorised by exactly the same rule as a claim on a session,
 * and that a surface added later is served everywhere at once.
 */
export async function claimParties(claimId: string, now: Date = new Date()): Promise<{
  surface: RefundSurface
  surfaceId: string
  buyerUserId: string | null
  sellerUserId: string | null
} | null> {
  const claim = await prisma.disputeClaim.findUnique({
    where: { id: claimId },
    select: { surface: true, surfaceId: true },
  })
  if (!claim) return null
  const facts = await adapterFor(claim.surface).facts(claim.surfaceId, now)
  if (!facts) return null
  return {
    surface: claim.surface,
    surfaceId: claim.surfaceId,
    buyerUserId: facts.buyerUserId,
    sellerUserId: facts.sellerUserId,
  }
}

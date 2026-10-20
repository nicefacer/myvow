/**
 * The party-to-party stage of a dispute (plan task B2; decision D10,
 * amendments M4 and M6).
 *
 * The buyer files a claim and the money freezes. From there the two of them
 * settle it, and MyVow only appears when they cannot:
 *
 *   respondToClaim      the seller answers -- accepting the buyer's figure, or
 *                       countering with one of their own, once.
 *   decideCounterOffer  the buyer accepts (which ends it, with nobody else
 *                       involved) or rejects (which escalates).
 *   withdrawClaim       the buyer drops it; the escrow goes back to its
 *                       ordinary release path.
 *   escalateOverdueClaims  the deadline cron. Silence from either side sends
 *                       the claim to a named human and awards nothing.
 *
 * Every figure passes through the band (src/lib/money/refund-band.ts) and every
 * move through the state table (claim-state.ts), so neither this module nor any
 * route can invent an edge or a percentage. What it adds on top of those two is
 * the settlement: a resolved claim either queues a refund for the next Friday
 * run or releases the escrow, and nothing in between.
 *
 * ONE COUNTER-OFFER, structurally. After a counter the claim is
 * AWAITING_CLIENT, and the table gives the seller no edge out of it, so a
 * second counter is impossible rather than merely discouraged -- an open
 * negotiation is a pressure tactic against whichever party needs the money
 * more.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import { COUNSELOR_REPLY_HOURS } from '@/lib/escrow/claims'
import { splitRefund } from '@/lib/escrow/money'
import { assertSettlementBps } from '@/lib/money/refund-band'
import { queueRefund } from '@/lib/money/refund-queue'
import { sourcesFor, type ClaimStatus } from '@/lib/disputes/claim-state'
import {
  tellBothEscalated,
  tellBuyerCounterOffer,
  tellBuyerSellerAccepted,
  tellSellerBuyerAccepted,
  tellSellerWithdrawn,
} from '@/lib/disputes/notices'

/**
 * The buyer gets exactly as long to decide as the seller got to answer.
 * Symmetry is easier to publish than two numbers, and it denies either side the
 * advantage of a longer clock.
 */
export const CLIENT_DECISION_HOURS = COUNSELOR_REPLY_HOURS

const HOUR_MS = 3_600_000
const STATEMENT_MIN = 20
const STATEMENT_MAX = 4_000

export class DisputeActionRefused extends Error {
  readonly status: number
  readonly code:
    | 'NOT_FOUND'
    | 'NOT_YOURS'
    | 'WRONG_STATE'
    | 'BAD_STATEMENT'
    | 'ALREADY_ANSWERED'
    | 'NO_COUNTER_OFFER'
    | 'FROZEN_BY_CHARGEBACK'

  constructor(code: DisputeActionRefused['code'], status: number, message: string) {
    super(message)
    this.name = 'DisputeActionRefused'
    this.code = code
    this.status = status
  }
}

type Parties = {
  claimId: string
  status: ClaimStatus
  requestedRefundBps: number
  counterOfferBps: number | null
  escrowId: string
  grossCents: number
  platformTakeCents: number
  counselorPayoutCents: number
  chargebackAt: Date | null
  /** The seller: the counselor's own user account. Null if they have none. */
  sellerUserId: string | null
  /** The buyer, resolved from the escrow's subject. */
  buyerUserId: string | null
}

/**
 * Who the two parties on a claim are.
 *
 * The buyer is reached through the escrow's subjectId rather than a user id,
 * because that is how counseling rows name a client -- the subject decoupling
 * is deliberate and this does not work around it, it follows it.
 */
async function parties(claimId: string): Promise<Parties> {
  const claim = await prisma.disputeClaim.findUnique({
    where: { id: claimId },
    select: {
      id: true,
      status: true,
      requestedRefundBps: true,
      counterOfferBps: true,
      escrowId: true,
      escrow: {
        select: {
          subjectId: true,
          counselorId: true,
          grossAmountSourceCents: true,
          platformTakeCents: true,
          counselorPayoutCents: true,
          chargebackAt: true,
        },
      },
    },
  })
  if (!claim) throw new DisputeActionRefused('NOT_FOUND', 404, 'That claim no longer exists.')

  const [counselor, buyer] = await Promise.all([
    prisma.counselor.findUnique({ where: { id: claim.escrow.counselorId }, select: { userId: true } }),
    prisma.user.findFirst({ where: { subjectId: claim.escrow.subjectId }, select: { id: true } }),
  ])

  return {
    claimId: claim.id,
    status: claim.status as ClaimStatus,
    requestedRefundBps: claim.requestedRefundBps,
    counterOfferBps: claim.counterOfferBps,
    escrowId: claim.escrowId,
    grossCents: claim.escrow.grossAmountSourceCents,
    platformTakeCents: claim.escrow.platformTakeCents,
    counselorPayoutCents: claim.escrow.counselorPayoutCents,
    chargebackAt: claim.escrow.chargebackAt,
    sellerUserId: counselor?.userId ?? null,
    buyerUserId: buyer?.id ?? null,
  }
}

function checkStatement(statement: string): string {
  const text = statement.trim()
  if (text.length < STATEMENT_MIN || text.length > STATEMENT_MAX) {
    throw new DisputeActionRefused(
      'BAD_STATEMENT',
      400,
      `Say what happened in your own words, between ${STATEMENT_MIN} and ${STATEMENT_MAX} characters. ` +
        'This is what a reviewer reads if the two of you cannot agree.'
    )
  }
  return text
}

/**
 * A claim whose escrow a card dispute has already emptied cannot be settled by
 * anybody: the buyer has their money from their bank, nothing was credited to
 * the seller, and the card network decides the rest. Refused here as well as in
 * the two money-movers, so the parties get the reason rather than a failure
 * when they try to agree.
 */
function checkNotFrozen(p: Parties): void {
  if (p.chargebackAt !== null) {
    throw new DisputeActionRefused(
      'FROZEN_BY_CHARGEBACK',
      409,
      'The bank that issued the card has already taken this payment back, so there is no money here for ' +
        'the two of you to divide. The outcome follows the card dispute rather than an agreement, and ' +
        'MyVow is working that with the card network.'
    )
  }
}

/**
 * The seller answers: accepting the buyer's figure, or countering with one of
 * their own.
 *
 * Accepting ends the claim at the buyer's number. Countering starts the buyer's
 * own 48 hours. Either way the statement is recorded first and encrypted, with
 * the same treatment as the claim it answers.
 */
export async function respondToClaim(input: {
  claimId: string
  actorUserId: string
  statement: string
  /** Absent means "I accept the figure you asked for". */
  counterOfferBps?: number
  now?: Date
}): Promise<{ status: 'RESOLVED' | 'AWAITING_CLIENT'; settledBps?: number }> {
  const now = input.now ?? new Date()
  const p = await parties(input.claimId)
  if (p.sellerUserId !== input.actorUserId) {
    throw new DisputeActionRefused('NOT_YOURS', 404, 'That claim is not against your work.')
  }
  checkNotFrozen(p)
  const statement = checkStatement(input.statement)

  const countering = input.counterOfferBps !== undefined
  const to: ClaimStatus = countering ? 'AWAITING_CLIENT' : 'RESOLVED'
  if (!sourcesFor(to, 'SELLER').includes(p.status)) {
    throw new DisputeActionRefused(
      'ALREADY_ANSWERED',
      409,
      p.status === 'AWAITING_CLIENT'
        ? 'You have already answered this claim and made one offer. It is with the buyer now; one offer ' +
          'each is the whole negotiation, so that neither of you can wear the other down.'
        : 'This claim is no longer waiting on you.'
    )
  }
  if (countering) assertSettlementBps(input.counterOfferBps as number)

  const sealed = encryptToBytes(statement)
  if (countering) {
    const claimed = await prisma.disputeClaim.updateMany({
      where: { id: p.claimId, status: { in: sourcesFor('AWAITING_CLIENT', 'SELLER') } },
      data: {
        status: 'AWAITING_CLIENT',
        encryptedCounselorReply: sealed,
        counselorRepliedAt: now,
        keyVersion: PHI_KEY_VERSION,
        counterOfferBps: input.counterOfferBps,
        counterOfferAt: now,
        clientDecisionDueAt: new Date(now.getTime() + CLIENT_DECISION_HOURS * HOUR_MS),
      },
    })
    if (claimed.count === 0) {
      throw new DisputeActionRefused('ALREADY_ANSWERED', 409, 'This claim is no longer waiting on you.')
    }
    // The buyer's clock has just started, so telling them is part of the move
    // rather than an extra: a deadline nobody was told about is not a deadline.
    await tellBuyerCounterOffer({
      buyerUserId: p.buyerUserId,
      requestedBps: p.requestedRefundBps,
      counterOfferBps: input.counterOfferBps as number,
      decisionDueAt: new Date(now.getTime() + CLIENT_DECISION_HOURS * HOUR_MS),
    })
    return { status: 'AWAITING_CLIENT' }
  }

  // Accepting the buyer's figure. The reply is recorded in the same statement
  // that settles it, so the record says what they agreed to and why.
  const claimed = await prisma.disputeClaim.updateMany({
    where: { id: p.claimId, status: { in: sourcesFor('RESOLVED', 'SELLER') } },
    data: {
      encryptedCounselorReply: sealed,
      counselorRepliedAt: now,
      keyVersion: PHI_KEY_VERSION,
    },
  })
  if (claimed.count === 0) {
    throw new DisputeActionRefused('ALREADY_ANSWERED', 409, 'This claim is no longer waiting on you.')
  }
  await settle(p, p.requestedRefundBps, 'SELLER', now)
  return { status: 'RESOLVED', settledBps: p.requestedRefundBps }
}

/** The buyer accepts the counter-offer, or rejects it and sends it to a human. */
export async function decideCounterOffer(input: {
  claimId: string
  actorUserId: string
  accept: boolean
  now?: Date
}): Promise<{ status: 'RESOLVED' | 'AWAITING_REVIEW'; settledBps?: number }> {
  const now = input.now ?? new Date()
  const p = await parties(input.claimId)
  if (p.buyerUserId !== input.actorUserId) {
    throw new DisputeActionRefused('NOT_YOURS', 404, 'That claim is not on your account.')
  }
  if (p.status !== 'AWAITING_CLIENT' || p.counterOfferBps === null) {
    throw new DisputeActionRefused('NO_COUNTER_OFFER', 409, 'There is no offer on this claim for you to answer.')
  }

  if (!input.accept) {
    const moved = await prisma.disputeClaim.updateMany({
      where: { id: p.claimId, status: { in: sourcesFor('AWAITING_REVIEW', 'BUYER') } },
      data: { status: 'AWAITING_REVIEW' },
    })
    if (moved.count === 0) {
      throw new DisputeActionRefused('WRONG_STATE', 409, 'This claim has already moved on.')
    }
    console.info('[disputes] a buyer rejected a counter-offer; it goes to a reviewer', { claimId: p.claimId })
    await tellBothEscalated({ buyerUserId: p.buyerUserId, sellerUserId: p.sellerUserId, reason: 'rejected' })
    return { status: 'AWAITING_REVIEW' }
  }

  checkNotFrozen(p)
  await settle(p, p.counterOfferBps, 'BUYER', now)
  return { status: 'RESOLVED', settledBps: p.counterOfferBps }
}

/** The buyer drops the claim, and the escrow goes back to its release path. */
export async function withdrawClaim(input: {
  claimId: string
  actorUserId: string
  now?: Date
}): Promise<{ status: 'WITHDRAWN' }> {
  const now = input.now ?? new Date()
  const p = await parties(input.claimId)
  if (p.buyerUserId !== input.actorUserId) {
    throw new DisputeActionRefused('NOT_YOURS', 404, 'That claim is not on your account.')
  }
  const moved = await prisma.disputeClaim.updateMany({
    where: { id: p.claimId, status: { in: sourcesFor('WITHDRAWN', 'BUYER') } },
    data: { status: 'WITHDRAWN' },
  })
  if (moved.count === 0) {
    throw new DisputeActionRefused('WRONG_STATE', 409, 'This claim has already ended.')
  }
  // Withdrawn is not "no refund agreed": it is no claim at all, so the session
  // returns to the ordinary release path rather than being released now.
  await unfreezeForOrdinaryRelease(p, now)
  await tellSellerWithdrawn({ sellerUserId: p.sellerUserId })
  return { status: 'WITHDRAWN' }
}

/**
 * The deadline cron. Silence from either side escalates the claim to a named
 * human; it never hands the money to the other party.
 *
 * Two conditional updateMany statements rather than a loop: the whole point is
 * that no money moves, so there is nothing to do per claim.
 */
export async function escalateOverdueClaims(now: Date = new Date()): Promise<{ escalated: number }> {
  // Read the ids BEFORE the claim, so the notices can name the two parties;
  // the claim itself is still the conditional updateMany, so a claim somebody
  // answered in between is not escalated and nobody is told it was.
  const overdueSellers = await prisma.disputeClaim.findMany({
    where: { status: 'AWAITING_COUNSELOR', counselorReplyDueAt: { lte: now } },
    select: { id: true },
  })
  const overdueBuyers = await prisma.disputeClaim.findMany({
    where: { status: 'AWAITING_CLIENT', clientDecisionDueAt: { lte: now } },
    select: { id: true },
  })

  let sellerSilent = 0
  let buyerSilent = 0
  for (const { id } of overdueSellers) {
    if (await escalateOne(id, 'AWAITING_COUNSELOR', 'seller-silent')) sellerSilent += 1
  }
  for (const { id } of overdueBuyers) {
    if (await escalateOne(id, 'AWAITING_CLIENT', 'buyer-silent')) buyerSilent += 1
  }

  const escalated = sellerSilent + buyerSilent
  if (escalated > 0) {
    console.info('[disputes] claims escalated to a reviewer on silence', { sellerSilent, buyerSilent })
  }
  return { escalated }
}

/**
 * Escalates one overdue claim and tells both sides why.
 *
 * The move is a conditional claim on the state it was read in, so a claim
 * answered between the read and this write stays where the answer left it --
 * and the notice goes out only to a claim this call actually moved, never to
 * one somebody had already dealt with.
 */
async function escalateOne(
  claimId: string,
  from: 'AWAITING_COUNSELOR' | 'AWAITING_CLIENT',
  reason: 'seller-silent' | 'buyer-silent'
): Promise<boolean> {
  const moved = await prisma.disputeClaim.updateMany({
    where: { id: claimId, status: from },
    data: { status: 'AWAITING_REVIEW' },
  })
  if (moved.count === 0) return false
  try {
    const p = await parties(claimId)
    await tellBothEscalated({ buyerUserId: p.buyerUserId, sellerUserId: p.sellerUserId, reason })
  } catch (error) {
    // The escalation stands; only the notice failed. Said quietly because the
    // emitter already swallows its own delivery failures, so reaching here
    // means something rarer (a deleted party).
    console.warn('[disputes] an escalated claim could not be notified', { claimId })
    void error
  }
  return true
}

/**
 * Ends a claim at an agreed figure.
 *
 * Two outcomes, and no third: either the buyer is owed money, which is queued
 * for the next Friday run (the escrow stays frozen until it goes out), or the
 * agreed figure is nothing, which means the work stands and the escrow returns
 * to its ordinary release path. A claim is never left resolved with the money
 * still frozen and nothing scheduled.
 */
async function settle(
  p: Parties,
  refundBps: number,
  by: 'SELLER' | 'BUYER',
  now: Date
): Promise<void> {
  assertSettlementBps(refundBps)
  const resolved = await prisma.disputeClaim.updateMany({
    where: { id: p.claimId, status: { in: sourcesFor('RESOLVED', by) } },
    data: {
      status: 'RESOLVED',
      resolutionRefundBps: refundBps,
      resolvedAt: now,
      settledBy: 'PARTIES',
    },
  })
  if (resolved.count === 0) {
    throw new DisputeActionRefused('WRONG_STATE', 409, 'This claim has already been decided.')
  }

  if (refundBps === 0) {
    await unfreezeForOrdinaryRelease(p, now)
    console.info('[disputes] the parties agreed no refund; the session returns to its release path', {
      claimId: p.claimId,
    })
    return
  }

  const split = splitRefund({
    grossCents: p.grossCents,
    platformTakeCents: p.platformTakeCents,
    counselorPayoutCents: p.counselorPayoutCents,
    refundBps,
  })
  const queued = await queueRefund({
    surface: 'ESCROW',
    surfaceId: p.escrowId,
    buyerUserId: p.buyerUserId ?? 'unknown',
    sellerUserId: p.sellerUserId,
    refundBps,
    refundCents: split.clientRefundCents,
    // Counseling prices include MyVow's commission rather than adding a fee on
    // top, so there is no separate transaction fee to keep back here.
    retainedFeeCents: 0,
    disputeClaimId: p.claimId,
    agreedAt: now,
  })
  console.info('[disputes] the parties agreed a refund; it is queued for the next run', {
    claimId: p.claimId,
    refundId: queued.refundId,
    dueRunAt: queued.dueRunAt.toISOString(),
  })
  // Tell the side that did not just act. The one who clicked knows.
  if (by === 'SELLER') {
    await tellBuyerSellerAccepted({
      buyerUserId: p.buyerUserId,
      refundBps,
      refundCents: split.clientRefundCents,
      dueRunAt: queued.dueRunAt,
    })
  } else {
    await tellSellerBuyerAccepted({ sellerUserId: p.sellerUserId, refundBps })
  }
}

/**
 * Puts a session back on its ordinary release path after a claim ends with no
 * money owed.
 *
 * DISPUTED -> HELD with the client window restored, NOT a release: the
 * counselor is paid by the same path and on the same clock as any other
 * delivered session, so a claim that fails changes nothing about how they are
 * paid. The window is measured from now rather than from the original delivery,
 * because the time the claim took is not time the client had to decide.
 */
async function unfreezeForOrdinaryRelease(p: Parties, now: Date): Promise<void> {
  if (p.chargebackAt !== null) return
  const { transitionEscrow, CLIENT_WINDOW_HOURS } = await import('@/lib/escrow/ledger')
  await transitionEscrow({
    escrowId: p.escrowId,
    to: 'HELD',
    action: 'CLAIM_CLOSED_NO_REFUND',
    actorClass: 'SYSTEM',
    data: { autoReleaseAt: new Date(now.getTime() + CLIENT_WINDOW_HOURS * HOUR_MS) },
  })
}

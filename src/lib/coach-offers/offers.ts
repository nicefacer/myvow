/**
 * In-chat offers: a coach's bespoke price, sent into a storefront thread.
 *
 * An offer IS a ServiceQuote (spec 4.5, amended 2026-10-12) -- the same hashed
 * scope, the same expiry, the same acceptance into escrow -- with the thread it
 * was sent into and an OFFER message that carries it there in sequence.
 *
 * THIS MODULE IS A DATA LAYER. Route-level concerns live in the routes under
 * src/app/api/coach/offers: sign-in, block checks in both directions, whether
 * the coach can actually be paid, the PRODUCT_LINK refusal, the moderation
 * screen and the clinical gate on acceptance. Do not call createOffer or
 * claimOffer from a new caller without doing the same.
 *
 * Every status change is an updateMany scoped by id, owner AND the statuses it
 * is legal to move from. The returned count is the answer, so ownership and the
 * legal transition are one atomic check with no read-then-write window -- and a
 * not-owned id is indistinguishable from an illegal transition.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { QuoteKind, QuoteStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { hashScope } from '@/lib/escrow/scope'
import { recordThreadTiming } from '@/lib/presence/response-time'

export type OfferKind = QuoteKind

/**
 * The kinds a coach may send. A CUSTOM_SESSION or BUNDLE is accepted into
 * escrow; a PRODUCT_LINK points at one of her own listed products and is
 * accepted down the ordinary product checkout at the offer's price.
 */
export const OFFER_SENDABLE_KINDS = ['CUSTOM_SESSION', 'BUNDLE', 'PRODUCT_LINK'] as const satisfies readonly OfferKind[]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * ServiceQuote.id is a Postgres uuid, so a malformed id would reach the driver
 * as an error and surface as a 500. A malformed id names no offer: say so.
 */
function isQuoteId(id: string): boolean {
  return UUID.test(id)
}

/**
 * The status a reader should see. Expiry is lazy: a SENT offer past expiresAt
 * reads EXPIRED without any job having run, the same approach as boostedUntil
 * and UserPresence. A terminal status is never overridden by the clock.
 */
export function effectiveStatus(quote: { status: string; expiresAt: Date }, now: Date = new Date()): string {
  if (quote.status === 'SENT' && quote.expiresAt <= now) return 'EXPIRED'
  return quote.status
}

/** The fields an offer card renders. Never contentHash, subjectId or counselorId. */
export const offerCardSelect = {
  id: true,
  kind: true,
  title: true,
  description: true,
  amountCents: true,
  currency: true,
  includedDeliverables: true,
  exclusions: true,
  durationLabel: true,
  deliveryDays: true,
  expiresAt: true,
  status: true,
  createdAt: true,
  productId: true,
  packageId: true,
} as const

export type OfferCard = {
  id: string
  kind: QuoteKind
  title: string
  description: string | null
  amountCents: number
  currency: string
  includedDeliverables: string
  exclusions: string
  durationLabel: string | null
  deliveryDays: number | null
  expiresAt: Date
  status: QuoteStatus
  createdAt: Date
  productId: string | null
  packageId: string | null
}

/** The card as a client sees it: status already resolved through the lazy expiry. */
export function toOfferView(offer: OfferCard, now: Date = new Date()) {
  return { ...offer, status: effectiveStatus(offer, now) }
}

export type CreateOfferInput = {
  counselorId: string
  /** The buyer's pseudonymous subject token, as every ServiceQuote is keyed. */
  subjectId: string
  conversationId: string
  /** The coach's user id: she must be a participant, and she writes the OFFER message. */
  senderUserId: string
  kind: OfferKind
  title: string
  description: string | null
  amountCents: number
  currency: string
  includedDeliverables: string
  exclusions: string
  durationLabel: string | null
  deliveryDays: number | null
  expiresInDays: number
  moderationFlag: string | null
  /** PRODUCT_LINK only: the coach's own listed product and package. */
  productId?: string | null
  packageId?: string | null
}

/**
 * Creates the offer AND the OFFER message that carries it into the thread, in
 * one transaction, so an offer can never exist without appearing in the thread.
 * Null when the sender is not a participant -- the route's 404.
 *
 * The scope is hashed exactly as POST /api/counselor/quotes hashes it, so what
 * was promised cannot be rewritten after the fact. The message counts as the
 * coach's reply for response-time purposes: an offer is an answer.
 */
export async function createOffer(input: CreateOfferInput, now: Date = new Date()): Promise<{ id: string; messageId: string } | null> {
  return prisma.$transaction(async (tx) => {
    const member = await tx.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId: input.conversationId, userId: input.senderUserId } },
      select: { id: true },
    })
    if (!member) return null

    const quote = await tx.serviceQuote.create({
      data: {
        counselorId: input.counselorId,
        subjectId: input.subjectId,
        conversationId: input.conversationId,
        kind: input.kind,
        title: input.title,
        description: input.description,
        amountCents: input.amountCents,
        currency: input.currency,
        includedDeliverables: input.includedDeliverables,
        exclusions: input.exclusions,
        contentHash: hashScope(input.includedDeliverables, input.exclusions),
        durationLabel: input.durationLabel,
        deliveryDays: input.deliveryDays,
        expiresAt: new Date(now.getTime() + input.expiresInDays * 86_400_000),
        moderationFlag: input.moderationFlag,
        productId: input.productId ?? null,
        packageId: input.packageId ?? null,
      },
      select: { id: true },
    })
    // The body is plain text for every reader that does not know OFFER yet
    // (inbox previews, notifications); the card itself comes from offerId.
    const message = await tx.message.create({
      data: {
        conversationId: input.conversationId,
        senderId: input.senderUserId,
        kind: 'OFFER',
        offerId: quote.id,
        body: `Sent an offer: ${input.title}`,
      },
      select: { id: true },
    })
    await tx.conversation.update({ where: { id: input.conversationId }, data: { lastMessageAt: now } })
    await tx.conversationParticipant.update({
      where: { conversationId_userId: { conversationId: input.conversationId, userId: input.senderUserId } },
      data: { lastReadAt: now },
    })
    await recordThreadTiming(tx, input.conversationId, true, now)
    return { id: quote.id, messageId: message.id }
  })
}

/**
 * The offers sent into a thread, oldest first, for a participant. A
 * non-participant gets an empty list rather than a throw.
 */
export async function listThreadOffers(conversationId: string, viewerUserId: string, now: Date = new Date()) {
  const member = await prisma.conversationParticipant.findUnique({
    where: { conversationId_userId: { conversationId, userId: viewerUserId } },
    select: { id: true },
  })
  if (!member) return []
  const offers = await prisma.serviceQuote.findMany({
    where: { conversationId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: offerCardSelect,
  })
  return offers.map((offer) => toOfferView(offer, now))
}

/**
 * One offer as its buyer may act on it, or null when it is not theirs (or does
 * not exist -- the two are deliberately the same answer).
 */
export async function offerForBuyer(quoteId: string, buyerSubjectId: string) {
  if (!isQuoteId(quoteId)) return null
  return prisma.serviceQuote.findFirst({
    where: { id: quoteId, subjectId: buyerSubjectId },
    select: { ...offerCardSelect, counselorId: true, subjectId: true, conversationId: true },
  })
}

/**
 * SENT -> DECLINED, by the buyer, while the offer is still open. False when
 * not theirs, already decided, or expired; a second decline is a no-op.
 */
export async function declineOffer(quoteId: string, buyerSubjectId: string, now: Date = new Date()): Promise<boolean> {
  if (!isQuoteId(quoteId)) return false
  const { count } = await prisma.serviceQuote.updateMany({
    where: { id: quoteId, subjectId: buyerSubjectId, status: 'SENT', expiresAt: { gt: now } },
    data: { status: 'DECLINED' },
  })
  return count === 1
}

/**
 * SENT -> WITHDRAWN, by the coach who sent it. False when not hers or already
 * decided. An offer that has lapsed may still be withdrawn: it changes nothing
 * a buyer can do, and it tidies the coach's own view.
 */
export async function withdrawOffer(quoteId: string, counselorId: string): Promise<boolean> {
  if (!isQuoteId(quoteId)) return false
  const { count } = await prisma.serviceQuote.updateMany({
    where: { id: quoteId, counselorId, status: 'SENT' },
    data: { status: 'WITHDRAWN' },
  })
  return count === 1
}

/**
 * SENT -> ACCEPTED, claimed BEFORE any escrow is created. Exactly one caller
 * wins a double-click; the loser sees false and must not create an escrow.
 */
export async function claimOffer(quoteId: string, buyerSubjectId: string, now: Date = new Date()): Promise<boolean> {
  if (!isQuoteId(quoteId)) return false
  const { count } = await prisma.serviceQuote.updateMany({
    where: { id: quoteId, subjectId: buyerSubjectId, status: 'SENT', expiresAt: { gt: now } },
    data: { status: 'ACCEPTED' },
  })
  return count === 1
}

/** Records the escrow a claimed offer became. */
export async function recordAcceptedEscrow(quoteId: string, escrowId: string): Promise<void> {
  await prisma.serviceQuote.updateMany({
    where: { id: quoteId, status: 'ACCEPTED', acceptedEscrowId: null },
    data: { acceptedEscrowId: escrowId },
  })
}

/** Records the product order a claimed PRODUCT_LINK offer became. */
export async function recordAcceptedOrder(quoteId: string, orderId: string): Promise<void> {
  await prisma.serviceQuote.updateMany({
    where: { id: quoteId, status: 'ACCEPTED', acceptedEscrowId: null, acceptedOrderId: null },
    data: { acceptedOrderId: orderId },
  })
}

/**
 * Undoes a claim whose escrow or order could not be created, so a failed
 * charge does not strand an offer nobody can accept. Only an ACCEPTED offer
 * with NO escrow and NO order is released: one that has either is a real sale
 * in progress and stays accepted (an abandoned product checkout reopens its
 * offer from markOrderExpired instead).
 */
export async function releaseClaim(quoteId: string): Promise<void> {
  await prisma.serviceQuote.updateMany({
    where: { id: quoteId, status: 'ACCEPTED', acceptedEscrowId: null, acceptedOrderId: null },
    data: { status: 'SENT' },
  })
}

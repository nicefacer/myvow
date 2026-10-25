/**
 * What a claim looks like to the two people in it (plan task: the screens).
 *
 * The pipeline was built API-first, so every rule already lives in
 * settle.ts, surfaces.ts, messages.ts and refund-band.ts. This is the read
 * side: one place that assembles what a buyer or a seller needs to SEE,
 * including the thing a screen must never get wrong -- whose turn it is, and
 * by when.
 *
 * Two decisions worth stating, because a screen could reasonably have gone the
 * other way:
 *
 *   BOTH PARTIES SEE BOTH STATEMENTS. They are arguing with each other about
 *   work one of them did; a buyer who cannot read the answer to their own claim
 *   cannot decide whether to accept it, and a seller who cannot read the claim
 *   cannot answer it. The thread is shared for the same reason. Nothing here is
 *   shown to anybody who is not a party or an administrator.
 *
 *   THE DEADLINE IS SHOWN AS THE CONSEQUENCE, not as a date in a corner. Both
 *   sides are on 48 hours and silence sends the claim to a reviewer, so the
 *   view says who it is waiting for, until when, and what happens if nothing
 *   is done -- which is the fairness of M4 expressed as text somebody will
 *   actually read.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { RefundSurface } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { decryptFromBytes } from '@/lib/encryption'
import { isOpen, type ClaimStatus } from '@/lib/disputes/claim-state'
import { adapterFor } from '@/lib/disputes/surfaces'
import { refundBandCeilingBps, refundBandFloorBps } from '@/lib/money/refund-band'
import { refundRunFor } from '@/lib/money/refund-window'

export type ClaimRole = 'BUYER' | 'SELLER' | 'ADMIN'

/** Who the claim is waiting for, which is the only thing a screen must get right. */
export type ClaimTurn =
  | { who: 'SELLER'; dueAt: Date | null }
  | { who: 'BUYER'; dueAt: Date | null }
  | { who: 'MYVOW'; dueAt: null }
  | { who: 'NOBODY'; dueAt: null }

export type ClaimCard = {
  id: string
  surface: RefundSurface
  surfaceId: string
  status: ClaimStatus
  claimType: string
  open: boolean
  /** The figures, in basis points, as the parties argue about them. */
  requestedBps: number
  counterOfferBps: number | null
  resolvedBps: number | null
  /** What the purchase was, in money, for a heading. */
  grossCents: number
  currency: string
  turn: ClaimTurn
  settledBy: 'PARTIES' | 'ADMIN' | null
  /** Set when a card dispute has taken the money and nobody here can move it. */
  frozenByChargeback: boolean
  filedAt: Date
  /** The Friday a refund agreed now would go out on, for a settled claim. */
  refundDueAt: Date | null
}

export type ClaimDetail = ClaimCard & {
  role: ClaimRole
  clientStatement: string
  sellerReply: string | null
  resolutionNote: string | null
  /** What the buyer gets back at the current figure, so nobody does the sum. */
  refundCentsAtRequested: number
  refundCentsAtCounterOffer: number | null
  bandFloorBps: number
  bandCeilingBps: number
}

const LABEL: Record<RefundSurface, string> = {
  ESCROW: 'Counseling session',
  COACH_ORDER: 'Coach service',
  COURSE_SALE: 'Course',
  SHOP_ITEM: 'Shop item',
}

export function surfaceLabel(surface: RefundSurface): string {
  return LABEL[surface]
}

function turnFor(claim: {
  status: ClaimStatus
  counselorReplyDueAt: Date
  clientDecisionDueAt: Date | null
}): ClaimTurn {
  switch (claim.status) {
    case 'AWAITING_COUNSELOR':
      return { who: 'SELLER', dueAt: claim.counselorReplyDueAt }
    case 'AWAITING_CLIENT':
      return { who: 'BUYER', dueAt: claim.clientDecisionDueAt }
    case 'AWAITING_REVIEW':
      return { who: 'MYVOW', dueAt: null }
    default:
      return { who: 'NOBODY', dueAt: null }
  }
}

function open(sealed: Uint8Array | null): string | null {
  if (!sealed) return null
  try {
    return decryptFromBytes(Buffer.from(sealed))
  } catch {
    return '(this could not be decrypted)'
  }
}

/**
 * Every claim this person is a party to, newest first.
 *
 * Found from their own purchases outwards: each adapter names the rows this
 * person bought or sold on its surface, and only claims against those rows are
 * read. The obvious alternative -- read the newest N claims and ask who each
 * one belongs to -- is what this used to do, and it is quietly wrong, because
 * whatever N is, the day the platform files N newer claims is the day somebody
 * opens their claim list and does not see their own dispute.
 *
 * A claim whose purchase has vanished is skipped rather than shown half-built:
 * a half-built money figure is worse than an absence.
 */
export async function listClaimsFor(
  userId: string,
  now: Date = new Date()
): Promise<{ asBuyer: ClaimCard[]; asSeller: ClaimCard[] }> {
  const surfaces: RefundSurface[] = ['ESCROW', 'COACH_ORDER', 'COURSE_SALE', 'SHOP_ITEM']
  const owned = await Promise.all(surfaces.map((surface) => adapterFor(surface).mine(userId)))
  const where = surfaces.flatMap((surface, i) => {
    const { asBuyer, asSeller } = owned[i]
    const mine = [...new Set([...asBuyer, ...asSeller])]
    return mine.length > 0 ? [{ surface, surfaceId: { in: mine } }] : []
  })
  if (where.length === 0) return { asBuyer: [], asSeller: [] }

  const claims = await prisma.disputeClaim.findMany({
    where: { OR: where },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      surface: true,
      surfaceId: true,
      status: true,
      claimType: true,
      requestedRefundBps: true,
      counterOfferBps: true,
      resolutionRefundBps: true,
      counselorReplyDueAt: true,
      clientDecisionDueAt: true,
      settledBy: true,
      createdAt: true,
      resolvedAt: true,
    },
  })

  const asBuyer: ClaimCard[] = []
  const asSeller: ClaimCard[] = []
  for (const claim of claims) {
    const facts = await adapterFor(claim.surface).facts(claim.surfaceId, now)
    if (!facts) continue
    const mine = facts.buyerUserId === userId ? asBuyer : facts.sellerUserId === userId ? asSeller : null
    if (!mine) continue
    mine.push({
      id: claim.id,
      surface: claim.surface,
      surfaceId: claim.surfaceId,
      status: claim.status as ClaimStatus,
      claimType: claim.claimType,
      open: isOpen(claim.status as ClaimStatus),
      requestedBps: claim.requestedRefundBps,
      counterOfferBps: claim.counterOfferBps,
      resolvedBps: claim.resolutionRefundBps,
      grossCents: facts.grossCents,
      currency: facts.currency,
      turn: turnFor({
        status: claim.status as ClaimStatus,
        counselorReplyDueAt: claim.counselorReplyDueAt,
        clientDecisionDueAt: claim.clientDecisionDueAt,
      }),
      settledBy: claim.settledBy,
      frozenByChargeback: facts.frozenByChargebackAt !== null,
      filedAt: claim.createdAt,
      refundDueAt:
        claim.resolutionRefundBps && claim.resolutionRefundBps > 0 && claim.resolvedAt
          ? refundRunFor(claim.resolvedAt)
          : null,
    })
  }
  return { asBuyer, asSeller }
}

/**
 * One claim, for whichever party (or administrator) is looking at it.
 *
 * Returns null for anybody who is not entitled to see it -- the same answer as
 * a claim that does not exist, so a screen cannot leak the existence of
 * somebody else's dispute through a 403.
 */
export async function claimDetailFor(
  claimId: string,
  viewerUserId: string,
  now: Date = new Date()
): Promise<ClaimDetail | null> {
  const claim = await prisma.disputeClaim.findUnique({
    where: { id: claimId },
    select: {
      id: true,
      surface: true,
      surfaceId: true,
      status: true,
      claimType: true,
      requestedRefundBps: true,
      counterOfferBps: true,
      resolutionRefundBps: true,
      counselorReplyDueAt: true,
      clientDecisionDueAt: true,
      settledBy: true,
      createdAt: true,
      resolvedAt: true,
      encryptedClientStatement: true,
      encryptedCounselorReply: true,
      encryptedResolutionNote: true,
    },
  })
  if (!claim) return null

  const adapter = adapterFor(claim.surface)
  const facts = await adapter.facts(claim.surfaceId, now)
  if (!facts) return null

  const viewer = await prisma.user.findUnique({ where: { id: viewerUserId }, select: { role: true } })
  const role: ClaimRole | null =
    facts.buyerUserId === viewerUserId
      ? 'BUYER'
      : facts.sellerUserId === viewerUserId
        ? 'SELLER'
        : viewer && (viewer.role === 'ADMIN' || viewer.role === 'SUPER_ADMIN')
          ? 'ADMIN'
          : null
  if (!role) return null

  return {
    id: claim.id,
    surface: claim.surface,
    surfaceId: claim.surfaceId,
    status: claim.status as ClaimStatus,
    claimType: claim.claimType,
    open: isOpen(claim.status as ClaimStatus),
    requestedBps: claim.requestedRefundBps,
    counterOfferBps: claim.counterOfferBps,
    resolvedBps: claim.resolutionRefundBps,
    grossCents: facts.grossCents,
    currency: facts.currency,
    turn: turnFor({
      status: claim.status as ClaimStatus,
      counselorReplyDueAt: claim.counselorReplyDueAt,
      clientDecisionDueAt: claim.clientDecisionDueAt,
    }),
    settledBy: claim.settledBy,
    frozenByChargeback: facts.frozenByChargebackAt !== null,
    filedAt: claim.createdAt,
    refundDueAt:
      claim.resolutionRefundBps && claim.resolutionRefundBps > 0 && claim.resolvedAt
        ? refundRunFor(claim.resolvedAt)
        : null,
    role,
    // Both parties read both accounts: a buyer who cannot see the answer
    // cannot decide whether to accept it.
    clientStatement: open(claim.encryptedClientStatement) ?? '',
    sellerReply: open(claim.encryptedCounselorReply),
    resolutionNote: open(claim.encryptedResolutionNote),
    refundCentsAtRequested: adapter.refundCents(facts, claim.requestedRefundBps),
    refundCentsAtCounterOffer:
      claim.counterOfferBps === null ? null : adapter.refundCents(facts, claim.counterOfferBps),
    bandFloorBps: refundBandFloorBps(),
    bandCeilingBps: refundBandCeilingBps(),
  }
}

/**
 * Whether this person may still raise a claim on a purchase, and why not.
 *
 * The screens ask before offering the button, so a buyer is told "this is
 * outside the window" on the page rather than after writing out their
 * complaint and pressing send.
 */
export async function claimability(
  input: { surface: RefundSurface; surfaceId: string; buyerUserId: string },
  now: Date = new Date()
): Promise<{ canClaim: boolean; reason: string | null; grossCents: number; currency: string } | null> {
  const facts = await adapterFor(input.surface).facts(input.surfaceId, now)
  if (!facts || facts.buyerUserId !== input.buyerUserId) return null
  return {
    canClaim: facts.claimable && facts.frozenByChargebackAt === null,
    reason: facts.frozenByChargebackAt
      ? 'Your bank has already taken this payment back, so there is nothing here to claim.'
      : facts.reason,
    grossCents: facts.grossCents,
    currency: facts.currency,
  }
}

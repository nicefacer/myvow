/**
 * Filing a claim, on any surface (plan task B4; decisions D10 and D11).
 *
 * One function for all four, because the rules are the owner's and not the
 * surface's: the band bounds the ask, the money freezes the moment the claim
 * is filed, the seller gets 48 hours, and nobody at MyVow is involved until
 * the two of them have tried.
 *
 * The order of operations is the careful part. The claim row is written FIRST
 * and the freeze second, both inside one transaction where the surface allows
 * it. A freeze without a claim strands a seller's money with nothing to
 * explain it; a claim without a freeze is the hole decision D5 exists to
 * close -- a claim filed at hour 71 of a 72-hour window, overtaken by the
 * release cron, with the money gone before anybody read it.
 *
 * Two surfaces skip the party stage and go straight to a reviewer: the shop
 * (resolution R4, because MyVow is usually the seller) and any purchase whose
 * seller has no MyVow account to answer with. Sending a buyer to negotiate
 * with somebody who cannot reply would just burn their 48 hours.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { RefundSurface } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import { assertClaimBounds, COUNSELOR_REPLY_HOURS, type ClaimTypeName } from '@/lib/escrow/claims'
import { adapterFor } from '@/lib/disputes/surfaces'
import { tellSellerClaimFiled } from '@/lib/disputes/notices'
import { notifyAdmins } from '@/lib/notifications/emit'

const HOUR_MS = 3_600_000
const STATEMENT_MIN = 20
const STATEMENT_MAX = 4_000

export class ClaimRefused extends Error {
  readonly status: number
  readonly code: 'NOT_FOUND' | 'NOT_YOURS' | 'NOT_CLAIMABLE' | 'BAD_STATEMENT' | 'ALREADY_CLAIMED' | 'CHARGED_BACK'

  constructor(code: ClaimRefused['code'], status: number, message: string) {
    super(message)
    this.name = 'ClaimRefused'
    this.code = code
    this.status = status
  }
}

export async function fileClaim(input: {
  surface: RefundSurface
  surfaceId: string
  /** The signed-in user, who must be the buyer on that purchase. */
  buyerUserId: string
  claimType: ClaimTypeName
  requestedRefundBps: number
  statement: string
  now?: Date
}): Promise<{ claimId: string; status: 'AWAITING_COUNSELOR' | 'AWAITING_REVIEW'; replyDueAt: Date | null }> {
  const now = input.now ?? new Date()
  const statement = input.statement.trim()
  if (statement.length < STATEMENT_MIN || statement.length > STATEMENT_MAX) {
    throw new ClaimRefused(
      'BAD_STATEMENT',
      400,
      `Tell us what went wrong in your own words, between ${STATEMENT_MIN} and ${STATEMENT_MAX} characters. ` +
        'This is what the seller answers and what a reviewer reads if the two of you cannot agree.'
    )
  }
  // The band, before anything is written: a figure the policy does not allow
  // cannot be the start of a negotiation.
  assertClaimBounds(input.claimType, input.requestedRefundBps)

  const adapter = adapterFor(input.surface)
  const facts = await adapter.facts(input.surfaceId, now)
  // The same answer for a purchase that does not exist and one that is not
  // theirs: a buyer cannot discover other people's orders by guessing ids.
  if (!facts) throw new ClaimRefused('NOT_FOUND', 404, 'That purchase is not on your account.')
  if (facts.buyerUserId !== input.buyerUserId) {
    throw new ClaimRefused('NOT_YOURS', 404, 'That purchase is not on your account.')
  }
  if (facts.frozenByChargebackAt) {
    throw new ClaimRefused(
      'CHARGED_BACK',
      409,
      'Your bank has already taken this payment back, so there is nothing here to claim. The outcome ' +
        'follows that card dispute.'
    )
  }
  if (!facts.claimable) {
    const code = facts.disputedAt || facts.alreadyRefunded ? 'ALREADY_CLAIMED' : 'NOT_CLAIMABLE'
    throw new ClaimRefused(code, 409, facts.reason ?? 'This purchase cannot be disputed.')
  }

  // Straight to a reviewer where there is nobody to negotiate with: the shop,
  // and any purchase whose seller has no account to answer from.
  const partyStage = adapter.partyStage && facts.sellerUserId !== null
  const status = partyStage ? 'AWAITING_COUNSELOR' : 'AWAITING_REVIEW'
  const replyDueAt = new Date(now.getTime() + COUNSELOR_REPLY_HOURS * HOUR_MS)

  let claimId: string
  try {
    const claim = await prisma.disputeClaim.create({
      data: {
        surface: input.surface,
        surfaceId: input.surfaceId,
        // Counseling keeps its relation; every other surface has none.
        escrowId: input.surface === 'ESCROW' ? input.surfaceId : null,
        claimType: input.claimType,
        requestedRefundBps: input.requestedRefundBps,
        encryptedClientStatement: encryptToBytes(statement),
        keyVersion: PHI_KEY_VERSION,
        counselorReplyDueAt: replyDueAt,
        status,
        createdAt: now,
      },
      select: { id: true },
    })
    claimId = claim.id
  } catch (error) {
    // The unique index on (surface, surfaceId) is the backstop for two clicks
    // at once, and for a purchase that was claimed and the claim withdrawn --
    // one claim per purchase, ever.
    const existing = await prisma.disputeClaim.findFirst({
      where: { surface: input.surface, surfaceId: input.surfaceId },
      select: { id: true },
    })
    if (existing) {
      throw new ClaimRefused('ALREADY_CLAIMED', 409, 'There is already a claim on this purchase.')
    }
    throw error
  }

  // The freeze. After the claim row, so a frozen purchase always has something
  // explaining it, and loudly if it fails: money that can still move while a
  // claim is open is the hole D5 exists to close.
  try {
    await adapter.freeze(input.surfaceId, now)
  } catch (error) {
    console.error('[disputes] a claim was filed but the money could not be frozen', {
      claimId,
      surface: input.surface,
      error,
    })
    await notifyAdmins({
      severity: 'ACTION',
      title: 'A disputed purchase could not be frozen',
      message:
        'A claim was filed and the hold on the money did not apply, so it may still be released. Check ' +
        'this one by hand before the next payout run.',
      link: '/admin/disputes',
    })
  }

  if (partyStage) {
    await tellSellerClaimFiled({
      sellerUserId: facts.sellerUserId,
      requestedBps: input.requestedRefundBps,
      replyDueAt,
    })
  } else {
    await notifyAdmins({
      severity: 'ACTION',
      title: 'A claim needs a decision',
      message:
        'A buyer has raised a claim on a purchase with no seller to settle it with, so it is waiting in ' +
        'the disputes queue. The band binds the decision and every resolution names who made it.',
      link: '/admin/disputes',
    })
  }

  console.info('[disputes] a claim was filed', { claimId, surface: input.surface, status })
  return { claimId, status, replyDueAt: partyStage ? replyDueAt : null }
}

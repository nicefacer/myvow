/**
 * Automatic Stripe verification of a queued withdrawal (money-safety core,
 * decision D4 step 2).
 *
 * The owner's rule: Stripe must authenticate the account before any money
 * moves, and a human only ever approves a figure the system has already
 * checked. So before an administrator sees a REQUESTED payout, the system
 * confirms two things with Stripe:
 *   1. the connected account the money would go to reports payouts enabled;
 *   2. the platform's own available balance covers the amount.
 * Both pass: REQUESTED -> VERIFIED (a SYSTEM move, see payout-state.ts).
 * Either fails: the payout stays REQUESTED and the reason is written to
 * verificationFailureReason, so the admin queue can say why and a later
 * attempt can try again. Nothing here moves money or touches the ledger.
 *
 * Cheap local checks run before any Stripe call, so a request that cannot pass
 * (already verified, no longer awaiting verification, account no longer ready
 * or changed here) costs nothing.
 *
 * Concurrency: the move to VERIFIED is one conditional updateMany whose WHERE
 * names every status that may legally move there (sourcesFor), and the caller
 * inspects `count`. Two racing verifications cannot both win: the loser's WHERE
 * no longer matches and it changes nothing. This depends on READ COMMITTED,
 * where the second statement re-evaluates its WHERE against the first's commit.
 * Stripe is called before the move because the move must not happen on a
 * refusal, so a race can cost one redundant Stripe read; it can never verify
 * twice or overwrite a later state.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { payoutDestination, type PayoutStripe } from '@/lib/shop/payouts'
import { sourcesFor, type PayoutStatus } from './payout-state'

export type VerificationResult = { ok: true } | { ok: false; reason: string }

/** verificationFailureReason is VarChar(300). */
const REASON_MAX = 300

/**
 * Records why verification did not pass, but only while the payout is still
 * awaiting verification: a payout that was verified or rejected meanwhile is
 * never annotated with a stale failure.
 */
async function refuse(payoutId: string, reason: string): Promise<VerificationResult> {
  const text = reason.slice(0, REASON_MAX)
  await prisma.shopPayout.updateMany({
    where: { id: payoutId, status: { in: sourcesFor('VERIFIED', 'SYSTEM') } },
    data: { verificationFailureReason: text },
  })
  return { ok: false, reason: text }
}

export async function verifyPayoutRequest(payoutId: string, stripeApi: PayoutStripe, now: Date = new Date()): Promise<VerificationResult> {
  const payout = await prisma.shopPayout.findUnique({
    where: { id: payoutId },
    select: { status: true, sellerUserId: true, amountCents: true, destinationAccountId: true },
  })
  if (!payout) return { ok: false, reason: 'Payout not found.' }

  // Cheap and local: an already verified request is done (idempotent), and one
  // that is no longer awaiting verification (rejected, paid, ...) never is.
  const status: PayoutStatus = payout.status
  if (status === 'VERIFIED') return { ok: true }
  if (!sourcesFor('VERIFIED', 'SYSTEM').includes(status)) {
    return { ok: false, reason: `This payout is ${status} and is not awaiting verification.` }
  }

  // Cheap and local: the seller's payout account must still be ready here, and
  // must still be the account stored on the payout. Stripe is checked, and the
  // Friday run pays, against the STORED account; if the seller has since moved
  // to another, a check of the new one would vouch for money sent to the old.
  // They can request again against the account they want.
  const destination = await payoutDestination(payout.sellerUserId)
  if (!destination.ready) return refuse(payoutId, 'Payouts are not enabled on the seller payout account.')
  if (destination.accountId !== payout.destinationAccountId) {
    return refuse(payoutId, 'The seller payout account changed after this request was made. Request the withdrawal again.')
  }

  // The account the money would actually go to is the one stored on the payout.
  let flags: { payoutsEnabled: boolean }
  let balance: { availableCents: number }
  try {
    flags = await stripeApi.retrieveAccountFlags(payout.destinationAccountId)
    if (!flags.payoutsEnabled) return refuse(payoutId, 'Stripe has not enabled payouts on the seller account.')
    balance = await stripeApi.retrieveBalance()
  } catch (error) {
    // Left REQUESTED so it can be tried again, but the cause is logged: a revoked
    // key or a bug must not look like a transient outage forever. The stored
    // reason stays generic (the seller may see it); the log carries the error and
    // the payout id only, no account id or amount.
    console.error(`[money] verification of payout ${payoutId} failed calling Stripe`, error)
    return refuse(payoutId, 'Stripe could not be reached to verify this payout. It will be checked again.')
  }
  if (balance.availableCents < payout.amountCents) {
    return refuse(payoutId, 'The platform Stripe balance does not cover this payout.')
  }

  const moved = await prisma.shopPayout.updateMany({
    where: { id: payoutId, status: { in: sourcesFor('VERIFIED', 'SYSTEM') } },
    data: { status: 'VERIFIED', verifiedAt: now, verificationFailureReason: null },
  })
  // count 0: a raced verification or a rejection got there first; nothing changed.
  if (moved.count === 0) return { ok: false, reason: 'This payout is no longer awaiting verification.' }
  return { ok: true }
}

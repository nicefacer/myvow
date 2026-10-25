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
 * WHO CALLS THIS. Two callers, and between them nothing queued can be missed:
 *   - checkQueuedPayout, from the request path, immediately after the claim
 *     commits. That is the ordering D4 step 2 asks for: the check happens
 *     before any human sees the payout. It never throws, because the money is
 *     already claimed by then and the seller must not be told their request
 *     failed when it did not.
 *   - retryQueuedVerifications, from the hourly payout-verification cron, for
 *     every payout still REQUESTED. A Stripe outage during the request, and a
 *     payout queued by a path with no request behind it (the dormancy sweep),
 *     both land here. Without it a transient failure would strand a seller
 *     whose balance is already debited until somebody read the admin queue:
 *     the Friday run only ever looks at AUTHORISED payouts.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { livePayoutStripe, payoutDestination, type PayoutStripe } from '@/lib/shop/payouts'
import { sourcesFor, type PayoutStatus } from './payout-state'

export type VerificationResult = { ok: true } | { ok: false; reason: string }

/**
 * What the seller is told when Stripe could not be consulted at all. Worded for
 * the seller (it is stored on the payout and the admin queue shows it) and the
 * same sentence verifyPayoutRequest uses for a Stripe call that threw, because
 * from the seller's side the two are the same thing.
 */
const UNREACHABLE = 'Stripe could not be reached to verify this payout. It will be checked again.'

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
    return refuse(payoutId, UNREACHABLE)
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

/**
 * The automatic check as a request path runs it: resolve the live Stripe client
 * and verify, best-effort.
 *
 * NEVER THROWS, and that is the point. By the time this runs, claimWithdrawal
 * has committed: the ledger is debited and the payout exists REQUESTED. A
 * failure here must not turn into an error answer that tells the seller their
 * withdrawal did not happen, and must not be a 500 that hides a claimed
 * balance. So every failure is logged with its cause and recorded on the payout
 * as a verification failure, which leaves it exactly where refuse() means it to
 * be: REQUESTED, with a reason, for the retry sweep and for the admin queue.
 *
 * The last resort is a log and nothing else: if even recording the reason
 * fails, the payout is still REQUESTED and the sweep will reach it.
 */
export async function checkQueuedPayout(payoutId: string, now: Date = new Date()): Promise<VerificationResult> {
  try {
    return await verifyPayoutRequest(payoutId, await livePayoutStripe(), now)
  } catch (error) {
    console.error(`[money] the automatic check of payout ${payoutId} could not run; it stays REQUESTED`, error)
    try {
      return await refuse(payoutId, UNREACHABLE)
    } catch (inner) {
      console.error(`[money] the automatic check of payout ${payoutId} could not even record why it did not run`, inner)
      return { ok: false, reason: UNREACHABLE }
    }
  }
}

/** Default number of queued payouts one sweep checks. */
const DEFAULT_RETRY_LIMIT = 200

export interface RetryVerificationOptions {
  now?: Date
  /** The most payouts one run checks, oldest request first. Default 200. */
  limit?: number
  /** Restrict the run to these sellers. An empty list checks nobody. Omitted means every seller. */
  sellerUserIds?: readonly string[]
}

export interface RetryVerificationResult {
  examined: number
  verified: number
  /** Still REQUESTED afterwards: the reason is on the payout and the next run tries again. */
  stillUnverified: number
}

/**
 * One pass of the retry sweep: every payout still awaiting verification is
 * checked again, oldest request first so the seller who asked earliest is
 * cleared earliest (the same order the Friday run pays in).
 *
 * The source statuses come from sourcesFor, never a literal, so a payout that
 * has moved on since the select is simply refused by verifyPayoutRequest's own
 * conditional claim rather than being dragged backwards. A failure on one
 * payout is logged with its cause and does not stop the rest -- one seller's
 * broken connected account must not cost every other seller their check.
 */
export async function retryQueuedVerifications(
  stripeApi: PayoutStripe,
  opts: RetryVerificationOptions = {}
): Promise<RetryVerificationResult> {
  const now = opts.now ?? new Date()
  const limit = opts.limit ?? DEFAULT_RETRY_LIMIT
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('The verification retry limit must be a whole number of at least 1.')
  const result: RetryVerificationResult = { examined: 0, verified: 0, stillUnverified: 0 }
  if (opts.sellerUserIds && opts.sellerUserIds.length === 0) return result

  const queued = await prisma.shopPayout.findMany({
    where: {
      status: { in: sourcesFor('VERIFIED', 'SYSTEM') },
      ...(opts.sellerUserIds ? { sellerUserId: { in: [...opts.sellerUserIds] } } : {}),
    },
    orderBy: [{ queuedAt: 'asc' }, { id: 'asc' }],
    take: limit,
    select: { id: true },
  })
  result.examined = queued.length

  for (const { id } of queued) {
    try {
      if ((await verifyPayoutRequest(id, stripeApi, now)).ok) result.verified += 1
      else result.stillUnverified += 1
    } catch (error) {
      console.error(`[money] the retry sweep could not check payout ${id}; it stays REQUESTED`, error)
      result.stillUnverified += 1
    }
  }
  return result
}

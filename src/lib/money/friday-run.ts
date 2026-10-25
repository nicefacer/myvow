/**
 * The Friday run (money-safety core, decision D5): the one place a seller's
 * money leaves MyVow. A withdrawal is queued REQUESTED (requests.ts), checked
 * with Stripe (verification.ts), and approved by a named administrator
 * (authorise.ts); only then does this run transfer it. Nothing else in the
 * codebase creates a Stripe transfer to a seller.
 *
 * Order is the whole point:
 *   1. refunds settle first (refund-settlement.ts; a failure there pays nobody);
 *   2. then AUTHORISED payouts transfer in queue order, queuedAt then id, so the
 *      first to ask is the first to be paid.
 *
 * Verification happened when the request was made, days earlier, so two things
 * are checked again immediately before each transfer, under the seller's wallet
 * lock:
 *   - the SELLER's ledger balance. The withdrawal was debited at request time,
 *     so a balance below zero now means a refund landed since and the money is
 *     no longer there. The payout is left AUTHORISED and counted payoutsStale,
 *     for a person to decide (reject it, or wait for earnings); it is not paid.
 *     That decision is reachable: AUTHORISED -> REJECTED is an ADMIN edge in
 *     payout-state.ts and rejectPayout returns the money, so a payout this run
 *     can never pay is not stranded for ever.
 *   - the PLATFORM's Stripe balance. Verification compared it with ONE payout;
 *     several authorised payouts can together exceed it. When it cannot cover
 *     this payout the payout is left AUTHORISED and counted payoutsDeferred. It
 *     is never FAILED: FAILED returns the money and tells the seller their
 *     withdrawal failed, when the seller did nothing wrong. Later, smaller
 *     payouts in the queue may still be covered and are still attempted.
 *
 * What FAILED is for. Only a transfer Stripe actually refused (a 4xx answer
 * that is not a conflict or a rate limit). An outcome we could not read (a
 * timeout, a dropped connection, a 5xx) does not say whether the money moved,
 * and returning it to the seller's balance might pay them twice. That payout is
 * left AUTHORISED (payoutsDeferred) and the cause is logged. Because the claim
 * rolls back, the row keeps no trace that a transfer may have been made, and
 * Stripe forgets an idempotency key after 24 hours while this run is weekly: a
 * retry a week later would be a brand new transfer and the seller would be paid
 * twice. So before anything is sent, Stripe is asked for the transfers it has
 * already made for this payout (metadata.payoutId; PayoutStripe.listTransfersFor).
 * One found is recorded as the payout's own and PAID, and nothing is sent. If
 * Stripe cannot be asked, nothing is sent either: the payout is deferred. The
 * idempotency key stays as the second line of defence for a retry within a day.
 *
 * Concurrency. One transaction per payout. It takes the seller's wallet lock
 * (the same pg_advisory_xact_lock key every wallet movement takes), claims
 * AUTHORISED -> PAID with an updateMany whose WHERE names the legal source
 * statuses (sourcesFor, never a literal), checks `count`, and only then calls
 * Stripe. The claim is the row lock: a second run that reaches the same payout
 * waits for the first, re-evaluates its WHERE after the commit (this depends on
 * READ COMMITTED) and gets count 0, so two runs cannot both transfer. The claim
 * commits only after the transfer succeeded; a refusal or a crash rolls it back
 * to AUTHORISED, which is the one state the table lets move to FAILED. A
 * refusal is then recorded in a second transaction: AUTHORISED -> FAILED and a
 * WITHDRAWAL_RETURN entry together, the return a new opposite entry because the
 * ledger is append-only (a database trigger rejects UPDATE and DELETE). The
 * idempotency key shop-withdrawal-<payoutId> is Stripe's own guard against
 * paying twice and must not change.
 *
 * The transaction spans the Stripe call on purpose (that is what makes the claim
 * a lock), so its timeout is longer than the Stripe client's own.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import type { PayoutStripe } from '@/lib/shop/payouts'
import { disputedHoldCents } from '@/lib/shop/ledger'
import { walletLockKey } from '@/lib/wallet/lock'
import { sourcesFor } from './payout-state'
import type { RefundSenders } from './refund-queue'
import { settleRefunds } from './refund-settlement'

const DEFAULT_LIMIT = 100
const MAX_LIMIT = 1000

/**
 * How many payouts one run attempts. The route has a five-minute budget and
 * each payout costs a couple of Stripe calls, so the run is bounded; what it
 * leaves is still AUTHORISED and the next run takes it, in order.
 * MONEY_FRIDAY_RUN_LIMIT overrides it with a whole number from 1 to 1000;
 * anything else falls back to 100.
 */
export function fridayRunLimit(env: NodeJS.ProcessEnv = process.env): number {
  const raw = (env.MONEY_FRIDAY_RUN_LIMIT ?? '').trim()
  if (!/^\d+$/.test(raw)) return DEFAULT_LIMIT
  const v = Number.parseInt(raw, 10)
  return v >= 1 && v <= MAX_LIMIT ? v : DEFAULT_LIMIT
}

/**
 * Longer than the Stripe client's own 80 second request timeout, so the
 * transaction never expires while a transfer is in flight (which would roll back
 * the claim after Stripe had perhaps already paid).
 */
const TRANSFER_TRANSACTION_TIMEOUT_MS = 120_000

/** failureReason is VarChar(300). */
const REASON_MAX = 300

export interface FridayRunResult {
  /** Refunds sent in phase 1, before any seller was paid (refund-queue.ts). */
  refundsSettled: number
  /** Includes a payout Stripe had already transferred, recorded without sending again (logged). */
  payoutsPaid: number
  /** Stripe refused the transfer: marked FAILED and the money returned. */
  payoutsFailed: number
  /** The seller's balance no longer covers it (a refund landed): left AUTHORISED. */
  payoutsStale: number
  /**
   * Left AUTHORISED for the next run through no fault of the seller: the platform
   * Stripe balance cannot cover it, Stripe could not be read, or the outcome of
   * the transfer is unknown. Each is logged with its cause.
   */
  payoutsDeferred: number
}

type Outcome = 'paid' | 'failed' | 'stale' | 'deferred' | 'skipped'

/** Thrown inside the claim to roll it back when Stripe has refused the transfer. */
class TransferRefused extends Error {
  readonly reason: string
  constructor(cause: unknown) {
    super('transfer refused')
    this.reason = (cause instanceof Error ? cause.message : 'transfer failed').slice(0, REASON_MAX)
  }
}

/**
 * Stripe answered and said no: a 4xx other than 409 (an idempotent request still
 * in flight) and 429 (rate limited), both of which say nothing about the money.
 * Anything without such a status (a timeout, a dropped connection, a 5xx, a bug
 * of ours) is not a refusal.
 */
function isDefiniteRefusal(error: unknown): boolean {
  const { statusCode, type } = (error ?? {}) as { statusCode?: unknown; type?: unknown }
  if (typeof statusCode === 'number') return statusCode >= 400 && statusCode < 500 && statusCode !== 409 && statusCode !== 429
  // The Stripe client rejects some requests before sending them (a validation
  // error): a StripeInvalidRequestError with no HTTP status. Nothing was sent,
  // so it is a refusal; left AUTHORISED it would be deferred every week for ever.
  return type === 'StripeInvalidRequestError'
}

type Candidate = { id: string; sellerUserId: string; amountCents: number; destinationAccountId: string; queuedAt: Date }

async function lockWallet(tx: Pick<typeof prisma, '$executeRaw'>, userId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${walletLockKey(userId)}))`
}

async function attemptTransfer(candidate: Candidate, stripeApi: PayoutStripe, now: Date): Promise<Outcome> {
  const { id, sellerUserId, amountCents, destinationAccountId, queuedAt } = candidate

  try {
    return await prisma.$transaction(
      async (tx) => {
        await lockWallet(tx, sellerUserId)

        // Under the lock the status is trustworthy: every PAID claim is made
        // under it. Already paid, failed or rejected by someone else means
        // there is nothing for this run to do.
        const current = await tx.shopPayout.findUnique({ where: { id }, select: { status: true } })
        if (!current || !sourcesFor('PAID', 'SYSTEM').includes(current.status)) return 'skipped'

        // Has Stripe already paid this? Asked before the re-checks below: money
        // that has already left needs no cover and no balance. If Stripe cannot
        // be asked, nothing is sent -- it might be a second payment.
        let already: Array<{ id: string }>
        try {
          already = await stripeApi.listTransfersFor({ payoutId: id, destinationAccountId, createdAfter: queuedAt })
        } catch (error) {
          console.error(`[money] friday run could not ask Stripe whether payout ${id} was already transferred`, error)
          return 'deferred'
        }
        if (already.length > 0) return recordExistingTransfer(tx, id, already, now)

        // Re-check 1: the seller's balance. The withdrawal's own debit is
        // already in it, so below zero means money has gone since verification.
        //
        // A claim filed AFTER the payout was authorised holds money back too
        // (plan task B4), and it has to count here or the one path that
        // actually sends the money would ignore the freeze: authorised on
        // Tuesday, disputed on Wednesday, paid on Friday.
        const entries = await tx.shopSellerLedgerEntry.findMany({
          where: { sellerUserId, walletKind: 'FIAT', availableAt: { lte: now } },
          select: { amountCents: true },
        })
        const held = await disputedHoldCents(sellerUserId)
        const available = entries.reduce((sum, e) => sum + e.amountCents, 0) - held
        if (available < 0) {
          console.warn(
            `[money] friday run left payout ${id} AUTHORISED: the seller balance no longer covers it` +
              (held > 0 ? ' (a claim is holding part of it)' : '')
          )
          return 'stale'
        }

        // Re-check 2: the platform's Stripe balance, read fresh for every payout
        // so earlier transfers in this run are already taken out of it.
        let platform: { availableCents: number }
        try {
          platform = await stripeApi.retrieveBalance()
        } catch (error) {
          console.error(`[money] friday run could not read the platform balance for payout ${id}`, error)
          return 'deferred'
        }
        if (platform.availableCents < amountCents) return 'deferred'

        // The claim. Conditional on the legal source statuses, with `count`
        // checked; the row lock it takes is what stops a concurrent run
        // transferring too.
        const claim = await tx.shopPayout.updateMany({
          where: { id, status: { in: sourcesFor('PAID', 'SYSTEM') } },
          data: { status: 'PAID', paidAt: now },
        })
        if (claim.count === 0) return 'skipped'

        let transferId: string
        try {
          const transfer = await stripeApi.createTransfer(
            {
              amount: amountCents,
              currency: 'usd',
              destination: destinationAccountId,
              metadata: { type: 'shop_withdrawal', payoutId: id },
            },
            // Stripe deduplicates on this key, so a replay cannot pay twice.
            `shop-withdrawal-${id}`
          )
          transferId = transfer.id
        } catch (error) {
          if (isDefiniteRefusal(error)) {
            console.error(`[money] friday run: Stripe refused the transfer for payout ${id}`, error)
            throw new TransferRefused(error)
          }
          // Rethrown: the claim rolls back and the payout stays AUTHORISED.
          console.error(`[money] friday run: the outcome of the transfer for payout ${id} is unknown; it will be retried`, error)
          throw error
        }

        try {
          await tx.shopPayout.update({ where: { id }, data: { stripeTransferId: transferId } })
        } catch (error) {
          // Stripe has paid but the record cannot be written, so the claim will
          // roll back. Name the transfer so it can be reconciled by hand.
          console.error(`[money] friday run: payout ${id} was transferred (${transferId}) but could not be recorded`, error)
          throw error
        }
        return 'paid'
      },
      { timeout: TRANSFER_TRANSACTION_TIMEOUT_MS }
    )
  } catch (error) {
    if (error instanceof TransferRefused) return recordRefusal(candidate, error.reason, now)
    // Already logged where it happened when it came from the transfer; anything
    // else (the database, for example) is logged here. Either way the payout
    // is still AUTHORISED and the next run tries it again.
    console.error(`[money] friday run left payout ${id} AUTHORISED`, error)
    return 'deferred'
  }
}

/**
 * Stripe has already transferred this payout (an earlier run's answer was lost):
 * record that transfer as the payout's own, AUTHORISED -> PAID, and send nothing.
 * Runs inside the seller's wallet lock, with the same conditional claim as a
 * normal payment. More than one transfer means the seller has already been paid
 * twice; the first is recorded and all are logged at error level, for a person
 * to recover.
 */
async function recordExistingTransfer(
  tx: Pick<typeof prisma, 'shopPayout'>,
  payoutId: string,
  transfers: Array<{ id: string }>,
  now: Date
): Promise<Outcome> {
  const [first] = transfers
  const claim = await tx.shopPayout.updateMany({
    where: { id: payoutId, status: { in: sourcesFor('PAID', 'SYSTEM') } },
    data: { status: 'PAID', paidAt: now, stripeTransferId: first.id },
  })
  if (claim.count === 0) return 'skipped'
  console.warn(`[money] friday run: payout ${payoutId} was already transferred by Stripe (${first.id}); recorded as paid, nothing sent`)
  if (transfers.length > 1) {
    console.error(
      `[money] friday run: payout ${payoutId} was transferred more than once by Stripe (${transfers.map((t) => t.id).join(', ')}); the seller has been overpaid`
    )
  }
  return 'paid'
}

/**
 * Records a refused transfer: AUTHORISED -> FAILED and the money back to the
 * seller as a new WITHDRAWAL_RETURN entry, in one transaction. The conditional
 * claim is what keeps a repeated or raced run from returning the money twice.
 */
async function recordRefusal(candidate: Candidate, reason: string, now: Date): Promise<Outcome> {
  const { id, sellerUserId, amountCents } = candidate
  try {
    return await prisma.$transaction(async (tx) => {
      await lockWallet(tx, sellerUserId)
      const moved = await tx.shopPayout.updateMany({
        where: { id, status: { in: sourcesFor('FAILED', 'SYSTEM') } },
        data: { status: 'FAILED', failureReason: reason },
      })
      // count 0: someone else already decided it; they own the return.
      if (moved.count === 0) return 'skipped'
      await tx.shopSellerLedgerEntry.create({
        data: {
          sellerUserId,
          kind: 'WITHDRAWAL_RETURN',
          amountCents,
          payoutId: id,
          availableAt: now,
          note: 'The withdrawal transfer was refused; the amount was returned to your balance.',
        },
      })
      return 'failed'
    })
  } catch (error) {
    console.error(`[money] friday run could not record the refusal of payout ${id}; it stays AUTHORISED`, error)
    return 'deferred'
  }
}

export async function runFridaySettlement(
  stripeApi: PayoutStripe,
  opts: { now?: Date; limit?: number; refundSenders?: RefundSenders } = {}
): Promise<FridayRunResult> {
  const now = opts.now ?? new Date()
  const limit = opts.limit ?? fridayRunLimit()
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('The Friday run limit must be a whole number of at least 1.')

  // Phase 1: refunds, before anybody is paid. If this throws, nothing below runs.
  // The senders are injectable for the same reason stripeApi is: a test must be
  // able to settle a refund without reaching a payment processor.
  const refundsSettled = await settleRefunds(now, opts.refundSenders)

  // Phase 2: authorised payouts, first come first served. queuedAt is
  // microsecond precision and id breaks any tie, so the order is total.
  const queue = await prisma.shopPayout.findMany({
    where: { status: { in: sourcesFor('PAID', 'SYSTEM') } },
    orderBy: [{ queuedAt: 'asc' }, { id: 'asc' }],
    take: limit,
    select: { id: true, sellerUserId: true, amountCents: true, destinationAccountId: true, queuedAt: true },
  })

  const result: FridayRunResult = { refundsSettled, payoutsPaid: 0, payoutsFailed: 0, payoutsStale: 0, payoutsDeferred: 0 }
  for (const candidate of queue) {
    const outcome = await attemptTransfer(candidate, stripeApi, now)
    if (outcome === 'paid') result.payoutsPaid += 1
    else if (outcome === 'failed') result.payoutsFailed += 1
    else if (outcome === 'stale') result.payoutsStale += 1
    else if (outcome === 'deferred') result.payoutsDeferred += 1
  }
  return result
}

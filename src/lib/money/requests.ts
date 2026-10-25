/**
 * Withdrawal as a request (money-safety core, decisions D3 and D4).
 *
 * A seller no longer withdraws and is paid in one step. They ask: the balance
 * is claimed and a ShopPayout is queued REQUESTED. Money leaves only in the
 * weekly Friday run, after an automatic Stripe check and a named human
 * approval (see payout-state.ts), so nothing here ever calls Stripe.
 *
 * claimWithdrawal is the one money-critical claim, and it exists exactly once:
 *   1. under the per-wallet advisory lock, read the AVAILABLE balance and
 *      refuse anything above it, so two clicks cannot spend the same money;
 *   2. in the same transaction, write the ShopPayout (REQUESTED, queuedAt) and
 *      a negative WITHDRAWAL ledger entry.
 * requestWithdrawal is the seller-facing wrapper that turns both gates on (the
 * weekly window and the minimum). An admin-initiated payout calls
 * claimWithdrawal directly with both off, so it cannot drift from this body.
 *
 * Concurrency: the advisory lock serialises claims per wallet; it is taken
 * inside the transaction (pg_advisory_xact_lock) and released at its end. The
 * balance read after the lock sees every prior committed claim because the
 * database runs at READ COMMITTED, where each statement takes a fresh snapshot.
 *
 * The ledger is append-only: nothing is edited, the debit is a new entry.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { CourseBuilderError as HttpError } from '@/lib/course-builder/errors'
import { walletLockKey } from '@/lib/wallet/lock'
import { minWithdrawalCents, payoutDestination } from '@/lib/shop/payouts'
import { disputedHoldCents } from '@/lib/shop/ledger'
import { WITHDRAWAL_ZONE, nextWindowOpensAt, windowOpen } from './window'
import { REJECTION_REASON_MAX } from './authorise'

export interface ClaimWithdrawalInput {
  userId: string
  /** null means everything available. */
  requestedCents: number | null
  now: Date
  /** Refuse unless the weekly window is open. Off only for an admin-initiated payout. */
  enforceWindow: boolean
  /** Refuse below the minimum withdrawal. Off only for an admin-initiated payout. */
  enforceFloor: boolean
  /** The admin who initiated this claim, recorded on the ledger entry. */
  initiatedByUserId?: string
  /** Why it was initiated, recorded on the ledger entry (REJECTION_REASON_MAX characters at most; longer is refused). */
  reason?: string
}

export interface QueuedWithdrawal {
  payoutId: string
  amountCents: number
  queuedAt: Date
}

/** "Thursday, October 22, 4:00 PM EDT": the zone is the withdrawal zone, never the server's. */
function describeInstant(at: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: WITHDRAWAL_ZONE,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(at)
}

export async function claimWithdrawal(input: ClaimWithdrawalInput): Promise<QueuedWithdrawal> {
  const { userId, requestedCents, now } = input

  // The reason is stored whole in the ledger note (a 300-character column) or
  // not at all: a longer one is refused here, before anything is claimed, and
  // never cut short.
  if (input.reason !== undefined && input.reason.length > REJECTION_REASON_MAX) {
    throw new HttpError(400, `The reason can be at most ${REJECTION_REASON_MAX} characters.`)
  }

  // Asked only when the window is shut: nextWindowOpensAt is strictly after
  // `now`, so inside an open window it would name next week's opening.
  if (input.enforceWindow && !windowOpen(now)) {
    throw new HttpError(409, `Withdrawals can only be requested during the weekly withdrawal window. It next opens ${describeInstant(nextWindowOpensAt(now))}.`)
  }

  const destination = await payoutDestination(userId)
  if (!destination.ready) throw new HttpError(409, 'Set up your payout account before withdrawing.')

  return prisma.$transaction(async (tx) => {
    // One claim at a time per wallet: the balance read and the debit are atomic
    // against a double-click. Held until this transaction ends.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${walletLockKey(userId)}))`
    const entries = await tx.shopSellerLedgerEntry.findMany({
      where: { sellerUserId: userId, walletKind: 'FIAT', availableAt: { lte: now } },
      select: { amountCents: true },
    })
    // A live claim holds part of the balance back (plan task B4, decision D5):
    // the money has to leave the payable balance the moment a dispute opens,
    // and a shop sale is already credited by the time anybody disputes it. Read
    // inside the lock with the entries, so a claim filed mid-request is either
    // wholly in or wholly out.
    const held = await disputedHoldCents(userId)
    const available = entries.reduce((sum, e) => sum + e.amountCents, 0) - held
    const amount = requestedCents ?? available
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new HttpError(
        409,
        held > 0
          ? 'There is nothing available to withdraw yet: a claim is holding the rest of your balance ' +
            'until it is settled.'
          : 'There is nothing available to withdraw yet.'
      )
    }
    // Order matters: "more than available" is checked before the floor, so a
    // negative or short balance is told it is short, not that it is below the minimum.
    if (amount > available) {
      throw new HttpError(
        409,
        held > 0
          ? `That is more than you can withdraw: $${(held / 100).toFixed(2)} of your balance is held by an ` +
            'open claim until it is settled.'
          : 'That is more than your available balance.'
      )
    }
    if (input.enforceFloor && amount < minWithdrawalCents()) {
      throw new HttpError(409, `The smallest withdrawal is $${(minWithdrawalCents() / 100).toFixed(2)}.`)
    }

    const payout = await tx.shopPayout.create({
      data: { sellerUserId: userId, amountCents: amount, destinationAccountId: destination.accountId, queuedAt: now },
      select: { id: true, queuedAt: true },
    })
    await tx.shopSellerLedgerEntry.create({
      data: {
        sellerUserId: userId,
        kind: 'WITHDRAWAL',
        amountCents: -amount,
        payoutId: payout.id,
        availableAt: now,
        note: input.reason ?? null,
        createdByUserId: input.initiatedByUserId ?? null,
      },
    })
    return { payoutId: payout.id, amountCents: amount, queuedAt: payout.queuedAt }
  })
}

/** A seller asks to withdraw: gated by the weekly window and the minimum. */
export function requestWithdrawal(userId: string, requestedCents: number | null, now: Date = new Date()): Promise<QueuedWithdrawal> {
  return claimWithdrawal({ userId, requestedCents, now, enforceWindow: true, enforceFloor: true })
}

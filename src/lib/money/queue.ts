/**
 * The administrator's payout queue (money-safety core, decision D4 step 3).
 *
 * D4 puts a named human in front of every outbound movement of money, over a
 * figure the system has already checked. That human needs somewhere to see the
 * figure. Without this read there was none: the authorise, reject and initiate
 * routes all take a payoutId and nothing in the application ever showed one, so
 * no payout could be authorised and -- worse -- none could be rejected either,
 * which is the only way a claimed balance comes back.
 *
 * WHICH PAYOUTS. Every payout an administrator can still decide, which is
 * exactly the set the state table names as able to move to REJECTED by an
 * ADMIN: REQUESTED (waiting for the automatic check, or left there by a failed
 * one), VERIFIED (checked, waiting for a human), and AUTHORISED (approved, but
 * the Friday run may be refusing it week after week because a refund left the
 * seller's balance short -- see friday-run.ts; rejecting it is the only way the
 * money goes back). Taken from sourcesFor so this list cannot drift from the
 * table, and never written as literals.
 *
 * WHAT IT SHOWS. The amount, the seller, the queue position (queuedAt) and the
 * result of the automatic check, including the reason it did not pass, which is
 * the whole point of showing REQUESTED rows at all: an administrator must be
 * able to tell "not checked yet" from "checked and Stripe said no". Never the
 * destination account id -- whether the money can be sent is what matters, and
 * payouts-view.ts keeps the same rule for the seller's own view.
 *
 * The seller's name and email come from identity.ts, which is the only module
 * that reads user PII, so this keeps working after the plaintext columns are
 * dropped. A seller whose account has since gone is listed with nulls rather
 * than disappearing: their payout still needs deciding.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { getIdentities } from '@/lib/identity'
import { sourcesFor, type PayoutStatus } from './payout-state'

/** How many payouts one page shows, oldest request first. */
const DEFAULT_LIMIT = 100
const MAX_LIMIT = 500

export interface PendingPayoutRow {
  payoutId: string
  status: PayoutStatus
  amountCents: number
  sellerUserId: string
  /** Null when the seller's account no longer exists; the payout still needs deciding. */
  sellerName: string | null
  sellerEmail: string | null
  /** ISO 8601. The queue position: the Friday run pays in this order. */
  queuedAt: string
  /** ISO 8601, or null while the automatic check has not passed. */
  verifiedAt: string | null
  /** Why the automatic check did not pass, or null. Set on a REQUESTED payout only. */
  verificationFailureReason: string | null
  /** ISO 8601, or null. Set once an administrator has authorised it. */
  authorisedAt: string | null
  authorisedByUserId: string | null
}

export interface PendingPayoutQuery {
  /** The most payouts to return, oldest request first. 1 to 500, default 100. */
  limit?: number
  /**
   * Narrow the queue to these sellers. An empty list returns nothing. Omitted
   * means every seller, which is what the admin page asks for.
   */
  sellerUserIds?: readonly string[]
}

export interface PendingPayouts {
  payouts: PendingPayoutRow[]
  /** What the whole listed queue comes to, so the figure being approved is visible as a total too. */
  totalCents: number
  /** True when more payouts are awaiting a decision than the limit returned. */
  truncated: boolean
}

/**
 * Every payout awaiting an administrator's decision, oldest request first --
 * the order the Friday run pays in, so the queue reads the way it will be paid.
 * queuedAt is microsecond precision and id breaks any tie, so the order is
 * total and a page boundary cannot repeat or skip a row.
 */
export async function listPendingPayouts(opts: PendingPayoutQuery = {}): Promise<PendingPayouts> {
  const limit = opts.limit ?? DEFAULT_LIMIT
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new RangeError(`The payout queue limit must be a whole number from 1 to ${MAX_LIMIT}.`)
  }
  if (opts.sellerUserIds && opts.sellerUserIds.length === 0) {
    return { payouts: [], totalCents: 0, truncated: false }
  }
  const undecided = {
    status: { in: sourcesFor('REJECTED', 'ADMIN') },
    ...(opts.sellerUserIds ? { sellerUserId: { in: [...opts.sellerUserIds] } } : {}),
  }

  const rows = await prisma.shopPayout.findMany({
    where: undecided,
    orderBy: [{ queuedAt: 'asc' }, { id: 'asc' }],
    take: limit,
    select: {
      id: true,
      status: true,
      amountCents: true,
      sellerUserId: true,
      queuedAt: true,
      verifiedAt: true,
      verificationFailureReason: true,
      authorisedAt: true,
      authorisedByUserId: true,
    },
  })
  const waiting = await prisma.shopPayout.count({ where: undecided })
  const identities = await getIdentities(rows.map((r) => r.sellerUserId))

  const payouts = rows.map((r) => {
    const who = identities.get(r.sellerUserId)
    const name = who ? `${who.firstName ?? ''} ${who.lastName ?? ''}`.trim() : ''
    return {
      payoutId: r.id,
      status: r.status as PayoutStatus,
      amountCents: r.amountCents,
      sellerUserId: r.sellerUserId,
      sellerName: name.length > 0 ? name : null,
      sellerEmail: who?.email ?? null,
      queuedAt: r.queuedAt.toISOString(),
      verifiedAt: r.verifiedAt?.toISOString() ?? null,
      verificationFailureReason: r.verificationFailureReason,
      authorisedAt: r.authorisedAt?.toISOString() ?? null,
      authorisedByUserId: r.authorisedByUserId,
    }
  })

  return {
    payouts,
    totalCents: payouts.reduce((sum, p) => sum + p.amountCents, 0),
    truncated: waiting > payouts.length,
  }
}

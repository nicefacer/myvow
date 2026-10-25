/**
 * Administrator decisions on a payout (money-safety core, decision D4 step 3).
 *
 * The owner's rule: no money leaves without a named person approving it. By the
 * time an administrator sees a payout the system has already checked it with
 * Stripe (verification.ts moved it REQUESTED -> VERIFIED), so the administrator
 * approves a figure the system has verified, never one they calculate. The
 * transfer itself is made later, in the weekly run.
 *
 *   authorisePayout  VERIFIED -> AUTHORISED   names the administrator and the time
 *   rejectPayout     REQUESTED, VERIFIED or AUTHORISED -> REJECTED, and the
 *                    money comes back
 *
 * AUTHORISED is rejectable because the Friday run can refuse an authorised
 * payout week after week: a refund landing after the request leaves the
 * seller's balance short, and the run then counts it payoutsStale and leaves it
 * alone for a person to decide. This is that decision. The run's own claim is
 * conditional on AUTHORISED under the seller's wallet lock, so a rejection
 * racing a transfer either waits and finds the payout PAID (and refuses with
 * 409, returning nothing) or wins and the run's claim matches no row.
 *
 * No administrator may authorise their own withdrawal (the owner's call, D4):
 * accountability for a money decision has to name someone other than the
 * beneficiary, as the dispute resolve route names the acting user.
 *
 * Both moves are one conditional claim: an updateMany whose WHERE names every
 * status that may legally make the move (sourcesFor, never a literal), with
 * `count` inspected afterwards. Two simultaneous clicks cannot both win: the
 * loser's WHERE no longer matches, it gets count 0 and changes nothing. This
 * depends on READ COMMITTED, where the second statement re-evaluates its WHERE
 * against the first's commit. Never read-then-update.
 *
 * A rejection returns the money with a WITHDRAWAL_RETURN ledger entry, because
 * the ledger is append-only (a database trigger rejects UPDATE and DELETE): the
 * return is a new opposite entry, never an edit. The status move and the return
 * are one transaction, so the payout is never REJECTED without its money back,
 * and a lost race writes no return.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { CourseBuilderError as HttpError } from '@/lib/course-builder/errors'
import { sourcesFor } from './payout-state'

/**
 * The rejection reason is stored in ShopSellerLedgerEntry.note, a 300-character
 * column, and nowhere else. A longer reason is refused rather than cut short:
 * the written reason a named person refused a withdrawal must never be silently
 * lost. The route validates against this same limit.
 */
export const REJECTION_REASON_MAX = 300

export async function authorisePayout(payoutId: string, adminUserId: string, now: Date = new Date()): Promise<void> {
  const payout = await prisma.shopPayout.findUnique({ where: { id: payoutId }, select: { sellerUserId: true } })
  if (!payout) throw new HttpError(404, 'Payout not found.')
  if (payout.sellerUserId === adminUserId) {
    throw new HttpError(403, 'You cannot authorise your own withdrawal. Another administrator must.')
  }

  const moved = await prisma.shopPayout.updateMany({
    // The seller is also excluded in the claim itself, so the rule holds even if
    // the read above were ever removed or raced.
    where: { id: payoutId, status: { in: sourcesFor('AUTHORISED', 'ADMIN') }, sellerUserId: { not: adminUserId } },
    data: { status: 'AUTHORISED', authorisedByUserId: adminUserId, authorisedAt: now },
  })
  // count 0: not VERIFIED (never checked with Stripe, or already authorised,
  // rejected, paid) or a raced click got there first. Nothing changed.
  if (moved.count === 0) throw new HttpError(409, 'This payout is no longer awaiting authorisation.')
}

/**
 * Deliberately no self-rejection rule: rejecting your own request only returns
 * your own money, so it needs no second person (unlike authorising it).
 */
export async function rejectPayout(payoutId: string, adminUserId: string, reason: string, now: Date = new Date()): Promise<void> {
  // Checked here, not only in the route, so a direct caller cannot lose data either.
  if (reason.length > REJECTION_REASON_MAX) {
    throw new HttpError(400, `A rejection reason can be at most ${REJECTION_REASON_MAX} characters.`)
  }
  const payout = await prisma.shopPayout.findUnique({ where: { id: payoutId }, select: { sellerUserId: true, amountCents: true } })
  if (!payout) throw new HttpError(404, 'Payout not found.')

  await prisma.$transaction(async (tx) => {
    const moved = await tx.shopPayout.updateMany({
      where: { id: payoutId, status: { in: sourcesFor('REJECTED', 'ADMIN') } },
      data: { status: 'REJECTED', rejectedByUserId: adminUserId, rejectedAt: now },
    })
    // count 0: already decided by someone else. Throwing here, before any
    // return is written, is what stops a second rejection refunding twice.
    if (moved.count === 0) throw new HttpError(409, 'This payout is no longer awaiting a decision.')

    await tx.shopSellerLedgerEntry.create({
      data: {
        sellerUserId: payout.sellerUserId,
        kind: 'WITHDRAWAL_RETURN',
        amountCents: payout.amountCents,
        payoutId,
        availableAt: now,
        note: reason,
        createdByUserId: adminUserId,
      },
    })
  })
}

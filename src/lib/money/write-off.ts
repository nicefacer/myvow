/**
 * Writing off a debt MyVow cannot recover (owner's ruling, 2026-10-20).
 *
 * A chargeback debits the seller the whole amount MyVow lost (amendment M2),
 * and the owner accepted the consequence: a seller can owe more than they ever
 * earned on that sale. The debt sits as a negative wallet balance and is repaid
 * out of their next earnings. A seller who never earns again leaves it unpaid,
 * and the owner's answer to that is: "we shall write off some debts when
 * necessary and bear it."
 *
 * This is that write-off, and it is deliberately a thin wrapper rather than a
 * new money path. adjustWallet already does the work -- a named admin, a
 * reason, an append-only entry, the person told -- so this adds only the two
 * rules a write-off needs and could not get from a general credit:
 *
 *   YOU CANNOT WRITE OFF WHAT IS NOT OWED. The balance has to be negative, and
 *   the amount is capped at the debt. A "write-off" larger than the debt is a
 *   gift, and a gift should have to be typed as one.
 *
 *   IT SAYS WHAT IT IS. The entry and the notice both call it a write-off, so
 *   that a year later nobody has to work out from an amount why somebody's
 *   wallet jumped. MyVow bears it, and the record says MyVow bore it.
 *
 * What it is NOT: forgiveness of a live chargeback. If the dispute is still
 * open, winning it returns the money on its own (reverseChargeback) and a
 * write-off now would hand the seller the same money twice.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { CourseBuilderError as HttpError } from '@/lib/course-builder/errors'
import { adjustWallet, walletBalance } from '@/lib/wallet/wallet'

const REASON_MIN = 10
const REASON_MAX = 200

export type WriteOff = {
  entryId: string
  writtenOffCents: number
  balanceBefore: number
  balanceAfter: number
}

/**
 * Clears some or all of a seller's negative balance, at a named admin's
 * decision.
 *
 * `amountCents` omitted writes off the whole debt, which is the common case:
 * the balance is what it is, and asking somebody to retype it invites a typo
 * in a money figure.
 */
export async function writeOffDebt(input: {
  adminUserId: string
  userId: string
  reason: string
  amountCents?: number
  now?: Date
}): Promise<WriteOff> {
  const now = input.now ?? new Date()
  const reason = input.reason.trim()
  if (reason.length < REASON_MIN || reason.length > REASON_MAX) {
    throw new HttpError(400, `Say why this is being written off, in ${REASON_MIN} to ${REASON_MAX} characters.`)
  }

  const before = await walletBalance(input.userId, now)
  const owed = -before.availableCents
  if (owed <= 0) {
    throw new HttpError(
      409,
      'There is nothing to write off: this wallet is not in debt. A payment to somebody who owes nothing ' +
        'is a credit, not a write-off, and goes through the ordinary adjustment.'
    )
  }

  const amount = input.amountCents ?? owed
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new HttpError(400, 'A write-off is a positive whole number of cents, or leave it blank for the whole debt.')
  }
  if (amount > owed) {
    throw new HttpError(
      409,
      `That is more than is owed. This wallet is ${(owed / 100).toFixed(2)} down; writing off more than the ` +
        'debt would be a payment, which is a different decision.'
    )
  }

  const { entryId } = await adjustWallet({
    adminUserId: input.adminUserId,
    userId: input.userId,
    direction: 'CREDIT',
    amountCents: amount,
    // The note is what an auditor reads a year later, so it names the thing.
    note: `Debt written off by MyVow: ${reason}`,
    now,
  })

  const after = await walletBalance(input.userId, now)
  console.info('[money] a debt was written off', {
    entryId,
    // No identities and no reason text in the log; the ledger entry has both.
    writtenOffCents: amount,
  })
  return {
    entryId,
    writtenOffCents: amount,
    balanceBefore: before.availableCents,
    balanceAfter: after.availableCents,
  }
}

/**
 * Sellers carrying a debt, worst first, for the desk that decides these.
 *
 * A negative available balance is the whole definition, and it has exactly two
 * sources: a chargeback that cost more than the seller held (M2), and a refund
 * of money already withdrawn. Both are money MyVow is out until the seller
 * earns again -- which is the judgement this list exists to support.
 */
export async function sellersInDebt(
  opts: { limit?: number; now?: Date } = {}
): Promise<Array<{ userId: string; owedCents: number; lastEntryAt: Date }>> {
  const limit = opts.limit ?? 100
  // `now` is a parameter rather than NOW(), as it is everywhere else in this
  // directory: the clock is an input to a money figure, so a test can fix it
  // and a reader can tell when the balance was true.
  const now = opts.now ?? new Date()
  const rows = await prisma.$queryRaw<Array<{ sellerUserId: string; balance: bigint; last: Date }>>`
    SELECT "sellerUserId",
           SUM("amountCents")::bigint AS balance,
           MAX("createdAt") AS last
    FROM shop_seller_ledger
    WHERE "walletKind" = 'FIAT' AND "availableAt" <= ${now}
    GROUP BY "sellerUserId"
    HAVING SUM("amountCents") < 0
    ORDER BY SUM("amountCents") ASC
    LIMIT ${limit}
  `
  return rows.map((r) => ({
    userId: r.sellerUserId,
    owedCents: -Number(r.balance),
    lastEntryAt: r.last,
  }))
}

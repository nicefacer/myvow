/**
 * The user's fiat wallet (owner decision 2026-10-14).
 *
 * Every user's wallet is the append-only ledger shop_seller_ledger (FIAT
 * entries): money lands in it (sales), leaves it (withdrawals to the user's
 * connected bank, payments inside MyVow), and an admin may take money the
 * user owes MyVow or correct an error in their favour. The balance is never a
 * stored number -- it is the sum of entries, each of which says why it exists.
 *
 * An admin DEBIT is applied in full even when it exceeds what is available:
 * the wallet goes negative, and the user's next earnings repay it before
 * anything is withdrawable again. That is the "debit automatically if they owe
 * us" rule -- no separate collection step.
 *
 * Every movement takes the same per-user lock as withdrawals, so a read of the
 * balance and the entry that spends it are atomic against each other.
 *
 * Nobody is paid straight to a bank (owner decision 2026-10-14). Coach money
 * -- sessions, courses, services -- is held in escrow until the work is done,
 * then RELEASED INTO this wallet (creditEarning); the user withdraws from here
 * to their connected bank (src/lib/shop/payouts.ts withdraw). A refund after
 * release takes the earning back (reverseEarning), which may leave the wallet
 * negative until the next earning repays it.
 *
 * A crypto wallet is reserved (WalletKind.CRYPTO) and not built yet.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { CourseBuilderError as HttpError } from '@/lib/course-builder/errors'
import { notify } from '@/lib/notifications/notify'
import { clearsAt } from '@/lib/money/clearing'
import { sellerBalance, type SellerBalance } from '@/lib/shop/ledger'
import { giveBackChargebackDebits } from './chargeback-reversal'
import { lockWallets, walletLockKey, WALLET_TX_OPTIONS } from './lock'

export type WalletBalance = SellerBalance

/** The user's fiat wallet balance and its breakdown. */
export function walletBalance(userId: string, now: Date = new Date()): Promise<WalletBalance> {
  return sellerBalance(userId, now)
}

export const MAX_ADJUSTMENT_CENTS = 10_000_000

/**
 * An admin takes money the user owes MyVow (DEBIT) or corrects an error in
 * the user's favour (CREDIT). A reason is required and recorded with the admin
 * who made it; the user is told.
 */
export async function adjustWallet(input: {
  adminUserId: string
  userId: string
  direction: 'DEBIT' | 'CREDIT'
  amountCents: number
  note: string
  now?: Date
}): Promise<{ entryId: string; balance: WalletBalance }> {
  const note = input.note.trim()
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > MAX_ADJUSTMENT_CENTS) {
    throw new HttpError(400, 'Enter an amount above zero.')
  }
  if (note.length < 5) throw new HttpError(400, 'Give a reason the user will understand.')
  if (input.adminUserId === input.userId) throw new HttpError(409, 'An admin cannot adjust their own wallet.')
  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } })
  if (!user) throw new HttpError(404, 'User not found.')

  const now = input.now ?? new Date()
  const entry = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${walletLockKey(input.userId)}))`
    return tx.shopSellerLedgerEntry.create({
      data: {
        sellerUserId: input.userId,
        kind: input.direction === 'DEBIT' ? 'ADMIN_DEBIT' : 'ADMIN_CREDIT',
        amountCents: input.direction === 'DEBIT' ? -input.amountCents : input.amountCents,
        walletKind: 'FIAT',
        note: note.slice(0, 300),
        createdByUserId: input.adminUserId,
        availableAt: now,
      },
      select: { id: true },
    })
  })

  try {
    const dollars = `$${(input.amountCents / 100).toFixed(2)}`
    await notify({
      userId: input.userId,
      category: 'billing',
      title: input.direction === 'DEBIT' ? 'Your wallet was debited' : 'Your wallet was credited',
      message: `${dollars} ${input.direction === 'DEBIT' ? 'was taken from' : 'was added to'} your wallet: ${note.slice(0, 200)}`,
    })
  } catch {
    console.warn('[wallet] adjustment notification failed')
  }
  return { entryId: entry.id, balance: await walletBalance(input.userId, now) }
}

/**
 * Pays for something inside MyVow from the wallet. Refused (false) when the
 * available balance does not cover it -- spending, unlike an admin debit,
 * never takes a wallet below zero.
 */
export async function payFromWallet(userId: string, amountCents: number, note: string, now: Date = new Date()): Promise<boolean> {
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new HttpError(400, 'Invalid amount.')
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${walletLockKey(userId)}))`
    const entries = await tx.shopSellerLedgerEntry.findMany({
      where: { sellerUserId: userId, walletKind: 'FIAT', availableAt: { lte: now } },
      select: { amountCents: true },
    })
    const available = entries.reduce((sum, e) => sum + e.amountCents, 0)
    if (available < amountCents) return false
    await tx.shopSellerLedgerEntry.create({
      data: { sellerUserId: userId, kind: 'PAYMENT', amountCents: -amountCents, walletKind: 'FIAT', note: note.slice(0, 300), availableAt: now },
    })
    return true
  })
}

/** A user's own wallet history, newest first. */
export async function walletHistory(userId: string, take = 50) {
  return prisma.shopSellerLedgerEntry.findMany({
    where: { sellerUserId: userId, walletKind: 'FIAT' },
    orderBy: { createdAt: 'desc' },
    take,
    select: { id: true, kind: true, amountCents: true, note: true, availableAt: true, createdAt: true },
  })
}

export type EarningKind = 'SESSION_EARNING' | 'COURSE_EARNING' | 'SERVICE_EARNING'

/**
 * Credits a released earning to the user's wallet. It clears for withdrawal
 * 3 days after the credit (decision D2, the service clearing window in
 * src/lib/money/clearing.ts), not at once. `input.now` is the credit instant,
 * not the availability instant. Runs inside the
 * caller's transaction, beside the claim that released the money, so a
 * release and its credit happen together or not at all. One per (sourceRef,
 * kind): a second call for the same source returns the first entry's id.
 * Credits need no wallet lock -- adding money can never overspend.
 */
export async function creditEarning(
  tx: Prisma.TransactionClient,
  input: { userId: string; kind: EarningKind; amountCents: number; sourceRef: string; note: string; now?: Date }
): Promise<string> {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) throw new Error('An earning must be a positive whole number of cents.')
  const existing = await tx.shopSellerLedgerEntry.findUnique({
    where: { sourceRef_kind: { sourceRef: input.sourceRef, kind: input.kind } },
    select: { id: true },
  })
  if (existing) return existing.id
  const entry = await tx.shopSellerLedgerEntry.create({
    data: {
      sellerUserId: input.userId,
      kind: input.kind,
      amountCents: input.amountCents,
      walletKind: 'FIAT',
      sourceRef: input.sourceRef,
      note: input.note.slice(0, 300),
      availableAt: clearsAt('SERVICE', input.now ?? new Date()),
    },
    select: { id: true },
  })
  return entry.id
}

/**
 * Takes back an earning that was already released, for a refund. Applied in
 * full even past zero, like an admin debit: the next earnings repay it. One
 * per source, so a repeated refund cannot debit twice.
 *
 * A reversal of money still inside its clearing window is itself held until
 * that credit clears, so the two net to zero at once and again when they
 * clear, instead of leaving a phantom negative available balance beside a
 * pending credit. A reversal of money that has already cleared is available
 * immediately, which is what drives the balance negative.
 */
export async function reverseEarning(
  input: { userId: string; amountCents: number; sourceRef: string; note: string; now?: Date },
  tx?: Prisma.TransactionClient
): Promise<void> {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) return
  if (tx) return reverseEarningIn(tx, input)
  await prisma.$transaction((inner) => reverseEarningIn(inner, input), WALLET_TX_OPTIONS)
}

/**
 * A card dispute on this sale may already have taken the money back from the
 * wallet (src/lib/money/chargeback.ts, linked by disputedSaleRef); only what it
 * has not is reversed here, so one transaction is never debited twice. The
 * check and the write are under the wallet lock a chargeback takes too, so the
 * two cannot both read "not yet taken".
 */
async function reverseEarningIn(
  tx: Prisma.TransactionClient,
  input: { userId: string; amountCents: number; sourceRef: string; note: string; now?: Date }
): Promise<void> {
  await lockWallets(tx, [input.userId])
  const existing = await tx.shopSellerLedgerEntry.findUnique({
    where: { sourceRef_kind: { sourceRef: input.sourceRef, kind: 'EARNING_REVERSAL' } },
    select: { id: true },
  })
  if (existing) return
  const disputed = await tx.shopSellerLedgerEntry.aggregate({
    where: { disputedSaleRef: input.sourceRef, kind: { in: ['CHARGEBACK', 'CHARGEBACK_REVERSAL'] } },
    _sum: { amountCents: true },
  })
  const alreadyTaken = Math.max(0, -(disputed._sum.amountCents ?? 0))
  const amountCents = input.amountCents - alreadyTaken
  if (amountCents <= 0) return
  const now = input.now ?? new Date()
  const credit = await tx.shopSellerLedgerEntry.findFirst({
    where: { sourceRef: input.sourceRef, kind: { in: ['SESSION_EARNING', 'COURSE_EARNING', 'SERVICE_EARNING'] }, walletKind: 'FIAT' },
    select: { availableAt: true },
  })
  const availableAt = credit && credit.availableAt > now ? credit.availableAt : now
  await tx.shopSellerLedgerEntry.create({
    data: {
      sellerUserId: input.userId,
      kind: 'EARNING_REVERSAL',
      amountCents: -amountCents,
      walletKind: 'FIAT',
      sourceRef: input.sourceRef,
      note: input.note.slice(0, 300),
      availableAt,
    },
  })
}

/**
 * A sale was refunded before it was ever released, so the seller will never be
 * credited the share a card dispute on it already took from their wallet. Give
 * that debit back. A released sale is different: its debit and its refund
 * reversal were netted against each other by reverseEarning, and the seller
 * does owe it, so callers use this only for a sale that was never credited.
 * Once per debit, and a later "dispute won" cannot give it back again.
 */
export async function returnChargebackOfUnreleasedSale(saleRef: string, now: Date = new Date()): Promise<number> {
  const returned = await giveBackChargebackDebits(
    { disputedSaleRef: saleRef },
    now,
    'Sale refunded before it was released; the card-dispute debit is returned'
  )
  return returned.length
}

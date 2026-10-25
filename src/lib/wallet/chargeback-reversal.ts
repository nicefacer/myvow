/**
 * Giving a chargeback debit back (CHARGEBACK_REVERSAL), for the two reasons it
 * happens: the platform won the dispute (the card network returned the money),
 * or the sale it was taken against was refunded before it was ever released, so
 * the seller was debited a share they will now never be credited.
 *
 * One reversal per debit, keyed "chargeback-reversal:..." on the ledger's unique
 * index on (sourceRef, kind), and an existence check under the wallet lock. So
 * however many of those reasons arrive, in whatever order and however often,
 * each debit is given back at most once.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { lockWallets, WALLET_TX_OPTIONS } from './lock'

/** The reversal's sourceRef for a chargeback debit's sourceRef. */
export function reversalRef(chargebackSourceRef: string): string {
  return chargebackSourceRef.replace(/^chargeback:/, 'chargeback-reversal:')
}

/**
 * Gives back every CHARGEBACK debit matching `where` that has not been given
 * back yet, to the same seller for the same amount, available at once. Returns
 * what this call returned (nothing for a debit already given back).
 */
export async function giveBackChargebackDebits(
  where: Prisma.ShopSellerLedgerEntryWhereInput,
  now: Date,
  note: string
): Promise<{ sellerUserId: string; amountCents: number }[]> {
  const candidates = await prisma.shopSellerLedgerEntry.findMany({
    where: { kind: 'CHARGEBACK', ...where },
    select: { sellerUserId: true },
  })
  if (candidates.length === 0) return []
  return prisma.$transaction(async (tx) => {
    await lockWallets(tx, candidates.map((c) => c.sellerUserId))
    // Re-read under the lock: what is owed back is decided here, not above.
    const originals = await tx.shopSellerLedgerEntry.findMany({
      where: { kind: 'CHARGEBACK', ...where },
      select: { sellerUserId: true, amountCents: true, sourceRef: true, disputedSaleRef: true },
    })
    const have = await tx.shopSellerLedgerEntry.findMany({
      where: { kind: 'CHARGEBACK_REVERSAL', sourceRef: { in: originals.map((o) => reversalRef(o.sourceRef as string)) } },
      select: { sourceRef: true },
    })
    const done = new Set(have.map((h) => h.sourceRef))
    const fresh = originals.filter((o) => !done.has(reversalRef(o.sourceRef as string)))
    if (fresh.length === 0) return []
    await tx.shopSellerLedgerEntry.createMany({
      data: fresh.map((o) => ({
        sellerUserId: o.sellerUserId,
        kind: 'CHARGEBACK_REVERSAL' as const,
        amountCents: -o.amountCents,
        walletKind: 'FIAT' as const,
        sourceRef: reversalRef(o.sourceRef as string),
        disputedSaleRef: o.disputedSaleRef,
        note: note.slice(0, 300),
        availableAt: now,
      })),
      skipDuplicates: true,
    })
    return fresh.map((o) => ({ sellerUserId: o.sellerUserId, amountCents: -o.amountCents }))
  }, WALLET_TX_OPTIONS)
}

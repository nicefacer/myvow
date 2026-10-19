/**
 * The one lock every movement of a user's wallet takes (withdrawals, admin
 * debits and credits, payments from the wallet), so a balance read and the
 * entry that spends it are atomic against each other.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Prisma } from '@prisma/client'

export function walletLockKey(userId: string): string {
  // Kept identical to the key withdrawals used before the wallet widened, so
  // a deploy mid-withdrawal still serialises against it.
  return `shop-withdraw:${userId}`
}

/**
 * Takes the wallet lock for each user, inside the caller's transaction, in a
 * fixed order so two movements touching the same users cannot deadlock. Held
 * until that transaction ends.
 */
export async function lockWallets(tx: Prisma.TransactionClient, userIds: readonly string[]): Promise<void> {
  for (const userId of [...new Set(userIds)].sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${walletLockKey(userId)}))`
  }
}

/**
 * Options for a transaction that takes the wallet lock. The lock can queue
 * behind a slow withdrawal or refund, and Prisma's default 5 second transaction
 * timeout is tight under load.
 */
export const WALLET_TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 }

/**
 * The one lock every movement of a user's wallet takes (withdrawals, admin
 * debits and credits, payments from the wallet), so a balance read and the
 * entry that spends it are atomic against each other.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
export function walletLockKey(userId: string): string {
  // Kept identical to the key withdrawals used before the wallet widened, so
  // a deploy mid-withdrawal still serialises against it.
  return `shop-withdraw:${userId}`
}

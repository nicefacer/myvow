/**
 * How a package total divides across its sessions.
 *
 * Pure, and exhaustively tested, because this is money being split N ways and
 * a rounding error here is a rounding error in somebody's payout.
 *
 * The last session absorbs the remainder, so the parts always sum to exactly
 * what was charged -- the same discipline splitFee uses, where the counselor
 * takes the rounding rather than letting a cent vanish.
 */
export function splitPackage(totalCents: number, sessionCount: number): number[] {
  if (!Number.isInteger(totalCents) || totalCents < 0) {
    throw new Error(`totalCents must be a non-negative integer, got ${totalCents}`)
  }
  if (!Number.isInteger(sessionCount) || sessionCount < 1) {
    throw new Error(`sessionCount must be a positive integer, got ${sessionCount}`)
  }

  const base = Math.floor(totalCents / sessionCount)
  const parts = Array<number>(sessionCount).fill(base)
  // Everything the floor divisions left behind goes to the final session.
  parts[sessionCount - 1] = totalCents - base * (sessionCount - 1)
  return parts
}

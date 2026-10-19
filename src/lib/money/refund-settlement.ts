/**
 * The refund phase of the Friday run (money-safety core, decision D5): money
 * owed back to buyers is settled BEFORE any seller is paid, so a payout can
 * never spend money a refund is about to claim.
 *
 * This is a seam, not yet a feature. There is no refund queue in this phase:
 * the existing refund paths are administrator-triggered and immediate, so there
 * is nothing waiting for Friday and this settles nothing and returns 0. A
 * later phase of this programme (queued-for-Friday refunds) fills this in. It
 * is built and wired now, ahead of the payouts and pinned by
 * __tests__/money-friday-run.integration.test.ts, because retrofitting an
 * ordering into a live money path is far worse than keeping one that already
 * exists. When that phase lands, this function must complete (or throw)
 * before runFridaySettlement transfers anything; the run already awaits it and
 * pays nobody if it throws.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/** Settles every refund queued for this run and returns how many were settled. */
export async function settleRefunds(_now: Date): Promise<number> {
  return 0
}

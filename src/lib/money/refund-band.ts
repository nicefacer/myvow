/**
 * The refund band (amendment M1, 2026-10-20). Where a seller attended the work
 * and has evidence they followed the buyer's instructions -- or solved the
 * problem by a different method the buyer then rejected -- the buyer is
 * refunded 30% to 80% of the agreed price and the seller keeps 70% down to
 * 20%.
 *
 * The band binds every route that can set a figure on such a claim: the
 * buyer's request, the seller's counter-offer, a mutual agreement, and an
 * administrator's resolution. A figure outside it is REFUSED, not clamped,
 * because clamping would silently settle a party at a figure they did not
 * agree to.
 *
 * Both bounds exist for a named reason, and they protect opposite sides:
 *
 *   THE FLOOR protects the buyer. Without it a seller who delivered badly
 *   could hold out for a token 5% and a buyer with no appetite for an
 *   escalation would take it.
 *
 *   THE CEILING protects the seller. Without it a buyer pressing "100% or I
 *   leave a bad review" takes the whole fee for work that was done, which is
 *   the Fiverr failure this programme exists to avoid: counselling is
 *   emotionally draining labour and free work drives the best coaches away.
 *
 * The two figures outside the band are not points in it. They belong to the
 * other two rows of the policy table, and assertSettlementBps admits them for
 * that reason only: nothing back, because the work was completed to the agreed
 * instructions and the buyer changed their mind (add-ons are the remedy for
 * that, not a refund); everything back, because the seller ignored the
 * instructions or attended under 40% of the task.
 *
 * Owner's earlier figure, for anybody reading the history: the design shipped
 * with the seller keeping 40-80% (a refund of 20-60%). The owner replaced it
 * with seller keeps 20-70% on 2026-10-20, widening what a buyer can recover.
 *
 * Both bounds are env-backed and validated the way clearing.ts is, because no
 * money constant lives at a call site.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

const MAX_BPS = 10_000
const DEFAULT_FLOOR_BPS = 3_000
const DEFAULT_CEILING_BPS = 8_000

/** Raised when a figure that would settle a claim sits outside the policy. */
export class RefundOutsideBandError extends Error {
  readonly requestedBps: number
  readonly floorBps: number
  readonly ceilingBps: number

  constructor(requestedBps: number, floorBps: number, ceilingBps: number) {
    super(
      `A refund of ${pct(requestedBps)} is outside the policy: an attended job is settled at ` +
        `${pct(floorBps)} to ${pct(ceilingBps)} back to the buyer, or at nothing where the work was ` +
        'done as agreed, or at everything where the seller ignored the instructions or attended ' +
        'under 40% of the task.'
    )
    this.name = 'RefundOutsideBandError'
    this.requestedBps = requestedBps
    this.floorBps = floorBps
    this.ceilingBps = ceilingBps
  }
}

function pct(bps: number): string {
  const whole = bps / 100
  return `${Number.isInteger(whole) ? whole : whole.toFixed(2)}%`
}

function parseBps(raw: string | undefined, fallback: number): number {
  const v = Number.parseInt(raw ?? '', 10)
  // String(v) rejects '3000.5', which parseInt would otherwise read as 3000:
  // a money bound is never silently truncated.
  if (!Number.isInteger(v) || v < 0 || v > MAX_BPS) return fallback
  if (raw !== undefined && raw.trim() !== String(v)) return fallback
  return v
}

/**
 * Both bounds together, because a configured pair can be inconsistent in a way
 * neither bound can see alone. An inverted band (floor above ceiling) would
 * refuse every figure, leaving no refund settleable at all, so an inverted
 * pair falls back to BOTH defaults rather than keeping half of it. Equal
 * bounds are allowed: that is a band of exactly one figure, and it settles.
 */
function bounds(env: NodeJS.ProcessEnv): { floorBps: number; ceilingBps: number } {
  const floorBps = parseBps(env.MONEY_REFUND_BAND_FLOOR_BPS, DEFAULT_FLOOR_BPS)
  const ceilingBps = parseBps(env.MONEY_REFUND_BAND_CEILING_BPS, DEFAULT_CEILING_BPS)
  if (floorBps > ceilingBps) {
    return { floorBps: DEFAULT_FLOOR_BPS, ceilingBps: DEFAULT_CEILING_BPS }
  }
  return { floorBps, ceilingBps }
}

/** The least a buyer is refunded on an attended job. Default 3000 bps (30%). */
export function refundBandFloorBps(env: NodeJS.ProcessEnv = process.env): number {
  return bounds(env).floorBps
}

/** The most a buyer is refunded on an attended job. Default 8000 bps (80%). */
export function refundBandCeilingBps(env: NodeJS.ProcessEnv = process.env): number {
  return bounds(env).ceilingBps
}

/** Whether a figure is a whole basis point inside the band, edges included. */
export function isInRefundBand(bps: number, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!Number.isInteger(bps)) return false
  const { floorBps, ceilingBps } = bounds(env)
  return bps >= floorBps && bps <= ceilingBps
}

/**
 * Refuses a figure that cannot settle a claim: inside the band, or one of the
 * two outcomes the policy names outside it (nothing, or everything).
 *
 * Use this on anything that ENDS a claim -- a counter-offer, an acceptance, an
 * administrator's resolution. A buyer's opening request on a quality shortfall
 * is narrower still and goes through assertClaimBounds, which admits no
 * extreme: a claim that the work was not attended at all, or that the
 * instructions were ignored, is a scope failure and is filed as one.
 */
export function assertSettlementBps(bps: number, env: NodeJS.ProcessEnv = process.env): void {
  if (!Number.isInteger(bps) || bps < 0 || bps > MAX_BPS) {
    throw new Error(`A refund figure must be a whole number of basis points from 0 to ${MAX_BPS}`)
  }
  if (bps === 0 || bps === MAX_BPS) return
  if (isInRefundBand(bps, env)) return
  const { floorBps, ceilingBps } = bounds(env)
  throw new RefundOutsideBandError(bps, floorBps, ceilingBps)
}

/**
 * The band in words, for a policy page, an email, or a refusal shown to a
 * party. States both sides of the same figure deliberately: the buyer reads
 * what they get back and the seller reads what they keep, and a sentence that
 * gives only one of them reads as a different deal to each.
 */
export function describeBand(env: NodeJS.ProcessEnv = process.env): string {
  const { floorBps, ceilingBps } = bounds(env)
  return (
    `a refund of ${pct(floorBps)} to ${pct(ceilingBps)}, so the seller keeps ` +
    `${pct(MAX_BPS - floorBps)} down to ${pct(MAX_BPS - ceilingBps)}`
  )
}

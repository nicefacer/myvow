/**
 * The published refund policy's own figures (decisions D6 and D7, confirmed as
 * amendment M7), in one place so the policy page, the refund routes and the
 * emails cannot disagree about them.
 *
 * Three rules live here:
 *
 *   DIGITAL FINALITY. A digital product is refundable for 7 hours after
 *   purchase and final afterwards. Physical goods are unaffected, and only
 *   MyVow sells those.
 *
 *   A FULL REFUND RETURNS THE PRICE, NOT THE TRANSACTION FEE. Pay $35 plus the
 *   fee and $35 comes back. That is arithmetic rather than a margin: the
 *   processor keeps its fee on a refunded charge, so the retained part covers a
 *   cost MyVow has already borne. It is only defensible if it is disclosed
 *   before purchase, which is why the policy page prints it.
 *
 *   THE EFFECTIVE DATE. The live policy page promised a 14-day cooling-off
 *   period. Seven hours is a material adverse change, so it binds purchases
 *   made ON OR AFTER the effective date only, and a purchase made under the
 *   published promise keeps it. Changing the terms of a completed sale after
 *   the fact is the kind of thing that produces chargebacks, which is the one
 *   outcome this programme is most trying to avoid.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

const HOUR_MS = 3_600_000

/**
 * Midnight US Eastern on 1 November 2026 (04:00 UTC), which gives the notice a
 * material change needs from the date the owner took the decision. Set
 * MONEY_REFUND_POLICY_EFFECTIVE_AT to an ISO instant to move it; an
 * unparseable value falls back to the default rather than binding nothing.
 */
const DEFAULT_EFFECTIVE_AT = '2026-11-01T04:00:00.000Z'

export function refundPolicyEffectiveAt(env: NodeJS.ProcessEnv = process.env): Date {
  const raw = (env.MONEY_REFUND_POLICY_EFFECTIVE_AT ?? '').trim()
  if (raw) {
    const at = new Date(raw)
    if (!Number.isNaN(at.getTime())) return at
  }
  return new Date(DEFAULT_EFFECTIVE_AT)
}

/** Whether this policy governs a purchase, or the one it superseded does. */
export function policyBindsPurchase(purchasedAt: Date, env: NodeJS.ProcessEnv = process.env): boolean {
  return purchasedAt.getTime() >= refundPolicyEffectiveAt(env).getTime()
}

/** Hours after purchase during which a digital product can still be refunded. */
export function digitalRefundHours(env: NodeJS.ProcessEnv = process.env): number {
  const v = Number.parseInt(env.MONEY_DIGITAL_REFUND_HOURS ?? '', 10)
  // 0 to 720 (30 days): 0 makes every digital sale final at once, and a figure
  // above a month is a typo rather than a policy.
  if (!Number.isInteger(v) || v < 0 || v > 720) return 7
  if ((env.MONEY_DIGITAL_REFUND_HOURS ?? '').trim() !== String(v)) return 7
  return v
}

/** The instant a digital purchase becomes final. */
export function digitalRefundDeadline(purchasedAt: Date, env: NodeJS.ProcessEnv = process.env): Date {
  return new Date(purchasedAt.getTime() + digitalRefundHours(env) * HOUR_MS)
}

export type DigitalRefundVerdict =
  /** Inside the 7 hours: a refund is allowed. */
  | { outcome: 'allowed'; finalAt: Date }
  /** Past the 7 hours: final, and the deadline it passed is named. */
  | { outcome: 'final'; finalAt: Date }
  /**
   * Bought before this policy took effect, so the superseded terms apply and
   * NOT the 7 hours. Deliberately not an answer: the caller routes to the old
   * rule (14 days, file not downloaded) or to a human, rather than this
   * module silently applying a promise the buyer never agreed to.
   */
  | { outcome: 'earlier-policy'; effectiveAt: Date }

/**
 * Whether a digital purchase can still be refunded.
 *
 * The boundary is exclusive at the deadline: at exactly 7 hours the purchase
 * is final. A deadline that included its own instant would make "within 7
 * hours" argue with itself for one millisecond a day, and every boundary in
 * this money system is written the same way round.
 */
export function digitalRefundable(
  input: { purchasedAt: Date; now: Date },
  env: NodeJS.ProcessEnv = process.env
): DigitalRefundVerdict {
  if (!policyBindsPurchase(input.purchasedAt, env)) {
    return { outcome: 'earlier-policy', effectiveAt: refundPolicyEffectiveAt(env) }
  }
  const finalAt = digitalRefundDeadline(input.purchasedAt, env)
  return input.now.getTime() < finalAt.getTime() ? { outcome: 'allowed', finalAt } : { outcome: 'final', finalAt }
}

/**
 * What a full refund returns, and what it keeps back.
 *
 * `priceCents` is what the thing cost; `transactionFeeCents` is what the buyer
 * paid on top of it (MyVow's commission and the processor's fee are both in
 * there -- spec A1 puts every fee on the buyer). The buyer gets the price. The
 * fee is retained, and named, so a receipt can say which is which.
 */
export function fullRefundCents(input: { priceCents: number; transactionFeeCents: number }): {
  refundCents: number
  retainedFeeCents: number
} {
  const price = Math.max(0, Math.trunc(input.priceCents))
  const fee = Math.max(0, Math.trunc(input.transactionFeeCents))
  return { refundCents: price, retainedFeeCents: fee }
}

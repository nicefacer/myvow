/**
 * What a chargeback costs MyVow, and how that cost is divided (amendment M2,
 * 2026-10-20).
 *
 * The owner's rule: "if MyVow got chargeback because of any seller, the seller
 * must be debited the exact amount MyVow was debited." So the figure a seller
 * bears is MyVow's LOSS, not the seller's earnings on the sale:
 *
 *   the amount the card network pulled back -- which includes MyVow's 17%
 *   commission, the processor's fee and any tax, none of which the seller ever
 *   received -- PLUS the processor's dispute fee, which the network adds on top
 *   of the pull.
 *
 * The owner was told the consequence before deciding and decided anyway, so it
 * is intended and not an oversight: A SELLER CAN OWE MORE ON A CHARGEBACK THAN
 * THEY EVER EARNED ON THAT SALE. A $5 digital sale disputed in full costs them
 * the $5, MyVow's cut, and roughly $15 of dispute fee. The ledger already
 * expects negative available balances and repays them out of later earnings,
 * so nothing new is needed to hold the debt -- but the debt is recovered from
 * future earnings and not from a bank, so a seller who never earns again
 * leaves it unpaid. That is a collections question, not a code one.
 *
 * Previously (spec A2) the seller bore only their own proportional share, and
 * MyVow absorbed its commission, the tax and the whole dispute fee. Two tests
 * that pinned that -- "never takes more from the seller than their share" and
 * "makes a seller who still holds the money whole" -- were correct then and
 * are deliberately reversed now.
 *
 * What is NOT reversed, and must not be: a sale whose value has already been
 * given back is not charged again. A refunded line, or a sale refunded before
 * the dispute landed, carries no unrefunded value, so it carries no share of
 * the loss. That guard is about double recovery, not about who bears the fee.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

/** The processor's fee for a dispute, borne by whoever caused it. */
export function disputeFeeCents(env: NodeJS.ProcessEnv = process.env): number {
  const v = Number.parseInt(env.MONEY_DISPUTE_FEE_CENTS ?? '', 10)
  // Stripe charges USD 15.00 per dispute in the US, which is where MyVow
  // operates (spec A5). Range 0 to 10000 cents: 0 disables it, and a figure
  // above $100 is a typo rather than a fee.
  if (!Number.isInteger(v) || v < 0 || v > 10_000) return 1_500
  if ((env.MONEY_DISPUTE_FEE_CENTS ?? '').trim() !== String(v)) return 1_500
  return v
}

/**
 * Everything one chargeback took from MyVow: the amount pulled, plus the
 * dispute fee. One dispute means one fee, however many sellers are in the
 * order.
 */
export function chargebackLossCents(
  disputeCents: number,
  env: NodeJS.ProcessEnv = process.env
): number {
  if (!Number.isInteger(disputeCents) || disputeCents <= 0) {
    throw new Error('A chargeback loss needs the positive whole number of cents the network pulled.')
  }
  return disputeCents + disputeFeeCents(env)
}

/**
 * Divides the loss between the parts of an order that caused it.
 *
 * `weights` is the unrefunded value of each part, in the order's own terms --
 * for the shop, each line's price times its quantity less what has been
 * refunded on it. Every part of the order carries a weight, MyVow's own lines
 * included, so that MyVow keeps the share of the loss its own goods caused and
 * no seller is charged for it. The shipping, the commission, the processor fee
 * and the tax are loadings on those lines, so dividing by line value divides
 * them too: a seller bears the fees and tax their own goods generated.
 *
 * Floored per part, so the shares never add up to more than the loss; the few
 * cents rounding leaves behind stay with MyVow, which is the right direction
 * for a figure nobody agreed to in advance.
 *
 * A single-seller sale is the degenerate case and comes out exactly right:
 * one weight, the whole loss.
 */
export function apportionLoss(weights: number[], lossCents: number): number[] {
  const total = weights.reduce((sum, w) => sum + Math.max(0, w), 0)
  if (total <= 0 || lossCents <= 0) return weights.map(() => 0)
  return weights.map((w) => (w <= 0 ? 0 : Math.floor((w * lossCents) / total)))
}

/**
 * What each part of an order bears: the loss, capped at what that order could
 * possibly have cost, then divided by the weights.
 *
 * The cap is a guard on the input and not a policy. A card network cannot pull
 * back more than it took, so a disputed amount above what the buyer paid means
 * the amount is wrong -- a malformed event, a dispute matched to the wrong
 * payment, a figure from a test -- and without the cap one bad number could
 * debit a seller any amount at all. The dispute fee sits outside the cap
 * because it genuinely is charged on top of the pull.
 *
 * `chargeCents` is what the buyer paid, which is MORE than the weights add up
 * to: MyVow's commission, the processor fee, the shipping and the tax are
 * loaded on top of the lines (spec A1, every fee comes from the buyer), and
 * the network pulls all of it. Pass 0 where the charge is not recorded, and
 * the weights stand in for it.
 */
export function lossBorneBy(
  weights: number[],
  lossCents: number,
  chargeCents: number,
  env: NodeJS.ProcessEnv = process.env
): number[] {
  const lines = weights.reduce((sum, w) => sum + Math.max(0, w), 0)
  const ceiling = (chargeCents > 0 ? chargeCents : lines) + disputeFeeCents(env)
  return apportionLoss(weights, Math.min(lossCents, ceiling))
}

/**
 * The clearing policy (money-safety core, decision D2). Earned money is not
 * withdrawable the moment it is credited: service, session and course earnings
 * clear 3 days after they are credited, and digital shop sales clear on the
 * same day, because D7 makes a digital purchase final after 7 hours.
 *
 * The windows are env-backed and validated the way shopEarningHoldDays is
 * (src/lib/shop/ledger.ts): an unset or invalid value falls back to the
 * default, and the accepted range is 0 to 90 days inclusive.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */

const DAY_MS = 86_400_000

export type ClearingKind = 'SERVICE' | 'DIGITAL_SALE'

/** Days after a service, session or course earning is credited before it clears. */
export function serviceClearingDays(env: NodeJS.ProcessEnv = process.env): number {
  const v = Number.parseInt(env.MONEY_SERVICE_CLEARING_DAYS ?? '', 10)
  return Number.isInteger(v) && v >= 0 && v <= 90 ? v : 3
}

/** Days after a digital shop sale is credited before it clears. */
export function digitalClearingDays(env: NodeJS.ProcessEnv = process.env): number {
  const v = Number.parseInt(env.MONEY_DIGITAL_CLEARING_DAYS ?? '', 10)
  return Number.isInteger(v) && v >= 0 && v <= 90 ? v : 0
}

/** The instant an earning credited at `from` becomes withdrawable. */
export function clearsAt(kind: ClearingKind, from: Date, env: NodeJS.ProcessEnv = process.env): Date {
  const days = kind === 'SERVICE' ? serviceClearingDays(env) : digitalClearingDays(env)
  return new Date(from.getTime() + days * DAY_MS)
}

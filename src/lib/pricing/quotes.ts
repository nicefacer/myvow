/**
 * Whether a bespoke quote can still be paid.
 *
 * Expiry is enforced at acceptance rather than by a scheduled sweep: an
 * expired quote has no consequence until somebody tries to pay it, so a job
 * that walked the table to mark them would be work with no effect.
 */
export interface AcceptableQuote {
  status: 'SENT' | 'ACCEPTED' | 'EXPIRED' | 'WITHDRAWN' | 'DECLINED'
  expiresAt: Date
}

export type QuoteAcceptVerdict =
  | { status: 'OK' }
  | { status: 'REJECTED'; reason: 'QUOTE_EXPIRED' | 'QUOTE_NOT_OPEN' }

export function canAcceptQuote(quote: AcceptableQuote, now: Date): QuoteAcceptVerdict {
  if (quote.status !== 'SENT') return { status: 'REJECTED', reason: 'QUOTE_NOT_OPEN' }
  if (quote.expiresAt <= now) return { status: 'REJECTED', reason: 'QUOTE_EXPIRED' }
  return { status: 'OK' }
}

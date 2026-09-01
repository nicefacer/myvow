import { canAcceptQuote, type AcceptableQuote } from '@/lib/pricing/quotes'

const NOW = new Date('2026-09-01T12:00:00Z')

function quote(over: Partial<AcceptableQuote> = {}): AcceptableQuote {
  return {
    status: 'SENT',
    expiresAt: new Date('2026-09-10T00:00:00Z'),
    ...over,
  }
}

describe('canAcceptQuote', () => {
  it('accepts a live quote', () => {
    expect(canAcceptQuote(quote(), NOW)).toEqual({ status: 'OK' })
  })

  // Expiry is enforced here rather than by a scheduled sweep: an expired quote
  // has no consequence until somebody tries to pay it.
  it('rejects an expired quote', () => {
    expect(canAcceptQuote(quote({ expiresAt: new Date('2026-08-31T00:00:00Z') }), NOW)).toEqual({
      status: 'REJECTED',
      reason: 'QUOTE_EXPIRED',
    })
  })

  it('rejects a quote expiring exactly now', () => {
    expect(canAcceptQuote(quote({ expiresAt: NOW }), NOW).status).toBe('REJECTED')
  })

  it('rejects a quote already accepted', () => {
    expect(canAcceptQuote(quote({ status: 'ACCEPTED' }), NOW)).toEqual({
      status: 'REJECTED',
      reason: 'QUOTE_NOT_OPEN',
    })
  })

  it('rejects a withdrawn quote', () => {
    expect(canAcceptQuote(quote({ status: 'WITHDRAWN' }), NOW)).toEqual({
      status: 'REJECTED',
      reason: 'QUOTE_NOT_OPEN',
    })
  })
})

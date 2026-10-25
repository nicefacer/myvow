import {
  REFUND_STATUSES,
  canTransition,
  isTerminal,
  sourcesFor,
  type RefundActor,
  type RefundStatus,
} from '@/lib/money/refund-state'

/**
 * The legal moves of a RefundRequest (plan task A1). A refund is agreed by the
 * two parties or decided by a named human, queued for the next Friday run, and
 * sent by that run -- so the only actors are SYSTEM and ADMIN, and neither a
 * buyer nor a seller can move the row once the figure is agreed.
 */
describe('the refund state table', () => {
  it('allows the documented edges', () => {
    expect(canTransition('AGREED', 'QUEUED', 'SYSTEM')).toBe(true)
    expect(canTransition('AGREED', 'CANCELLED', 'ADMIN')).toBe(true)
    expect(canTransition('QUEUED', 'SENT', 'SYSTEM')).toBe(true)
    expect(canTransition('QUEUED', 'FAILED', 'SYSTEM')).toBe(true)
    expect(canTransition('QUEUED', 'CANCELLED', 'ADMIN')).toBe(true)
  })

  /**
   * A gateway refusal is not the end of the money. The run marks it FAILED
   * with the reason and the next run picks it up again, exactly as an
   * authorised payout the Friday run cannot pay has a way back.
   */
  it('lets a failed refund be queued again', () => {
    expect(canTransition('FAILED', 'QUEUED', 'SYSTEM')).toBe(true)
    expect(canTransition('FAILED', 'CANCELLED', 'ADMIN')).toBe(true)
  })

  it('never sends a refund that was not queued first', () => {
    expect(canTransition('AGREED', 'SENT', 'SYSTEM')).toBe(false)
    expect(canTransition('FAILED', 'SENT', 'SYSTEM')).toBe(false)
  })

  it('never lets a buyer or a seller move a refund', () => {
    for (const actor of ['BUYER', 'SELLER'] as RefundActor[]) {
      for (const from of REFUND_STATUSES) {
        for (const to of REFUND_STATUSES) {
          expect(canTransition(from, to, actor)).toBe(false)
        }
      }
    }
  })

  it('never lets the system cancel, which is a named human decision', () => {
    expect(canTransition('AGREED', 'CANCELLED', 'SYSTEM')).toBe(false)
    expect(canTransition('QUEUED', 'CANCELLED', 'SYSTEM')).toBe(false)
  })

  it('names every source state for a move, for an updateMany WHERE', () => {
    expect(sourcesFor('QUEUED', 'SYSTEM').sort()).toEqual(['AGREED', 'FAILED'])
    expect(sourcesFor('SENT', 'SYSTEM')).toEqual(['QUEUED'])
    expect(sourcesFor('CANCELLED', 'ADMIN').sort()).toEqual(['AGREED', 'FAILED', 'QUEUED'])
    expect(sourcesFor('SENT', 'ADMIN')).toEqual([])
  })

  it('treats a sent or cancelled refund as terminal, and nothing else', () => {
    expect(isTerminal('SENT')).toBe(true)
    expect(isTerminal('CANCELLED')).toBe(true)
    expect(isTerminal('AGREED')).toBe(false)
    expect(isTerminal('QUEUED')).toBe(false)
    // FAILED is NOT terminal: the money is still owed and the next run retries.
    expect(isTerminal('FAILED')).toBe(false)
  })

  it('covers every status in the table, so a new one cannot be forgotten', () => {
    for (const status of REFUND_STATUSES) {
      expect(() => isTerminal(status as RefundStatus)).not.toThrow()
    }
    expect(REFUND_STATUSES).toHaveLength(5)
  })
})

import {
  describeRefundTiming,
  missedItsRun,
  refundCutoffAt,
  refundRunFor,
  refundRunHour,
  refundSendDay,
  worksRefundsAt,
} from '@/lib/money/refund-window'

/**
 * The weekly refund cycle (amendment M5): worked Monday to Thursday, cutoff
 * Thursday 16:00 US Eastern, sent on Friday only.
 *
 * Every instant here is written in UTC with its Eastern wall clock named in a
 * comment, and the suite crosses both daylight-saving transitions, because the
 * cutoff is a wall-clock time and a fixed-offset implementation would be an
 * hour out for eight months of the year.
 */
const utc = (iso: string) => new Date(iso)

describe('worksRefundsAt', () => {
  it('works Monday to Thursday and not Friday, Saturday or Sunday', () => {
    // 2026-10-19 is a Monday. Noon Eastern each day of that week.
    expect(worksRefundsAt(utc('2026-10-19T16:00:00Z'))).toBe(true) // Mon
    expect(worksRefundsAt(utc('2026-10-20T16:00:00Z'))).toBe(true) // Tue
    expect(worksRefundsAt(utc('2026-10-21T16:00:00Z'))).toBe(true) // Wed
    expect(worksRefundsAt(utc('2026-10-22T16:00:00Z'))).toBe(true) // Thu
    expect(worksRefundsAt(utc('2026-10-23T16:00:00Z'))).toBe(false) // Fri: the run
    expect(worksRefundsAt(utc('2026-10-24T16:00:00Z'))).toBe(false) // Sat
    expect(worksRefundsAt(utc('2026-10-25T16:00:00Z'))).toBe(false) // Sun
  })

  it('reads the day in Eastern, not UTC', () => {
    // Friday 2026-10-23 00:30 UTC is still Thursday 20:30 in New York.
    expect(worksRefundsAt(utc('2026-10-23T00:30:00Z'))).toBe(true)
    // Saturday 00:30 UTC is Friday evening in New York: the run day.
    expect(worksRefundsAt(utc('2026-10-24T00:30:00Z'))).toBe(false)
  })
})

describe('refundCutoffAt', () => {
  it('is the next Thursday at 16:00 Eastern', () => {
    // Monday 2026-10-19; Thursday 2026-10-22 16:00 EDT is 20:00 UTC.
    expect(refundCutoffAt(utc('2026-10-19T16:00:00Z')).toISOString()).toBe('2026-10-22T20:00:00.000Z')
  })

  it('moves to next week once this week has passed it', () => {
    // Thursday 20:00:01 UTC is one second past the cutoff.
    expect(refundCutoffAt(utc('2026-10-22T20:00:01Z')).toISOString()).toBe('2026-10-29T20:00:00.000Z')
  })

  it('is 16:00 Eastern on either side of a daylight-saving change', () => {
    // EST (UTC-5) in January: 21:00 UTC. 2027-01-18 is a Monday.
    expect(refundCutoffAt(utc('2027-01-18T16:00:00Z')).toISOString()).toBe('2027-01-21T21:00:00.000Z')
    // EDT (UTC-4) in July: 20:00 UTC. 2027-07-12 is a Monday.
    expect(refundCutoffAt(utc('2027-07-12T16:00:00Z')).toISOString()).toBe('2027-07-15T20:00:00.000Z')
  })
})

describe('refundRunFor', () => {
  it('sends a refund agreed early in the week on that same Friday', () => {
    // Monday 2026-10-19 -> Friday 2026-10-23 09:00 EDT = 13:00 UTC.
    expect(refundRunFor(utc('2026-10-19T16:00:00Z')).toISOString()).toBe('2026-10-23T13:00:00.000Z')
  })

  it('still catches that Friday when agreed a minute before the cutoff', () => {
    expect(refundRunFor(utc('2026-10-22T19:59:00Z')).toISOString()).toBe('2026-10-23T13:00:00.000Z')
  })

  /**
   * The owner's rule, and the one case worth writing out: a minute past the
   * cutoff means a whole week's wait, because the only sending day is Friday
   * and the next cutoff is seven days away. "Honoured from Monday" is what
   * that week is spent doing.
   */
  it('waits a week when agreed a minute after the cutoff', () => {
    expect(refundRunFor(utc('2026-10-22T20:01:00Z')).toISOString()).toBe('2026-10-30T13:00:00.000Z')
  })

  it('sends a weekend agreement on the following Friday, not the one just gone', () => {
    // Saturday 2026-10-24 -> cutoff Thursday 29th -> Friday 30th.
    expect(refundRunFor(utc('2026-10-24T16:00:00Z')).toISOString()).toBe('2026-10-30T13:00:00.000Z')
  })

  it('keeps the Friday wall clock across a daylight-saving change', () => {
    // January: 09:00 EST = 14:00 UTC.
    expect(refundRunFor(utc('2027-01-18T16:00:00Z')).toISOString()).toBe('2027-01-22T14:00:00.000Z')
  })

  it('is always after the cutoff it belongs to', () => {
    for (let hours = 0; hours < 24 * 14; hours += 7) {
      const at = new Date(Date.UTC(2026, 9, 19, 0, 0) + hours * 3_600_000)
      expect(refundRunFor(at).getTime()).toBeGreaterThan(refundCutoffAt(at).getTime())
    }
  })

  it('follows a configured run hour', () => {
    const env = { MONEY_REFUND_RUN_HOUR: '14' } as never
    // 14:00 EDT = 18:00 UTC.
    expect(refundRunFor(utc('2026-10-19T16:00:00Z'), env).toISOString()).toBe('2026-10-23T18:00:00.000Z')
  })
})

describe('missedItsRun', () => {
  it('is false before the run and true at or after it', () => {
    const agreed = utc('2026-10-19T16:00:00Z')
    expect(missedItsRun(agreed, utc('2026-10-23T12:59:59Z'))).toBe(false)
    expect(missedItsRun(agreed, utc('2026-10-23T13:00:00Z'))).toBe(true)
  })
})

describe('the published figures', () => {
  it('defaults to a 9am run on the day the withdrawal window closes', () => {
    expect(refundRunHour({} as never)).toBe(9)
    expect(refundSendDay({} as never)).toBe(5)
  })

  it('falls back to the default hour for anything out of range', () => {
    for (const raw of ['', '24', '-1', '9.5', 'nine']) {
      expect(refundRunHour({ MONEY_REFUND_RUN_HOUR: raw } as never)).toBe(9)
    }
  })

  it('describes the cycle in the words the policy page prints', () => {
    expect(describeRefundTiming({} as never)).toEqual({
      worked: 'Monday to Thursday',
      cutoff: 'Thursday at 4:00 pm US Eastern time',
      sent: 'Friday',
    })
  })

  it('describes a reconfigured cycle rather than the policy page outliving it', () => {
    const env = { MONEY_WINDOW_OPEN_DAY: 'WED', MONEY_WINDOW_OPEN_HOUR: '12', MONEY_WINDOW_CLOSE_DAY: 'THU' } as never
    expect(describeRefundTiming(env)).toEqual({
      worked: 'Monday to Wednesday',
      cutoff: 'Wednesday at 12:00 noon US Eastern time',
      sent: 'Thursday',
    })
  })
})

import { WITHDRAWAL_ZONE, windowOpen, nextWindowOpensAt, windowOpenDay, windowOpenHour, windowCloseDay, windowCloseHour } from '@/lib/money/window'

describe('withdrawal window', () => {
  it('is pinned to the IANA zone, not a fixed offset', () => {
    expect(WITHDRAWAL_ZONE).toBe('America/New_York')
  })

  // 2026-10-22 is a Thursday. EDT (UTC-4) is in force in October.
  it('opens at Thursday 16:00 Eastern and not a minute before', () => {
    expect(windowOpen(new Date('2026-10-22T19:59:00Z'))).toBe(false)
    expect(windowOpen(new Date('2026-10-22T20:00:00Z'))).toBe(true)
  })

  it('closes at Friday 08:00 Eastern', () => {
    expect(windowOpen(new Date('2026-10-23T11:59:00Z'))).toBe(true)
    expect(windowOpen(new Date('2026-10-23T12:00:00Z'))).toBe(false)
  })

  it('is shut on every other day', () => {
    expect(windowOpen(new Date('2026-10-21T20:00:00Z'))).toBe(false) // Wednesday
    expect(windowOpen(new Date('2026-10-24T20:00:00Z'))).toBe(false) // Saturday
    expect(windowOpen(new Date('2026-10-26T20:00:00Z'))).toBe(false) // Monday
  })

  // Review Focus 1: EST (UTC-5) is in force in January, so the same wall
  // clock is an hour later in UTC. A fixed-offset implementation fails here.
  it('tracks the zone across the daylight-saving change', () => {
    expect(windowOpen(new Date('2027-01-21T20:59:00Z'))).toBe(false)
    expect(windowOpen(new Date('2027-01-21T21:00:00Z'))).toBe(true)
    expect(windowOpen(new Date('2027-01-22T12:59:00Z'))).toBe(true)
    expect(windowOpen(new Date('2027-01-22T13:00:00Z'))).toBe(false)
  })

  it('reports when the window next opens', () => {
    expect(nextWindowOpensAt(new Date('2026-10-19T12:00:00Z')).toISOString()).toBe('2026-10-22T20:00:00.000Z')
  })

  it('reports the next opening in EST as well as EDT', () => {
    expect(nextWindowOpensAt(new Date('2027-01-18T12:00:00Z')).toISOString()).toBe('2027-01-21T21:00:00.000Z')
  })

  it('names the following week once this week window has opened', () => {
    expect(nextWindowOpensAt(new Date('2026-10-22T20:00:00Z')).toISOString()).toBe('2026-10-29T20:00:00.000Z')
    expect(nextWindowOpensAt(new Date('2026-10-23T14:00:00Z')).toISOString()).toBe('2026-10-29T20:00:00.000Z')
  })

  it('crosses the November fall-back change when finding the next opening', () => {
    // Thu 2026-11-05 16:00 is EST (the clocks went back on 2026-11-01).
    expect(nextWindowOpensAt(new Date('2026-10-30T12:00:00Z')).toISOString()).toBe('2026-11-05T21:00:00.000Z')
  })

  it('defaults the bounds to Thursday 16:00 through Friday 08:00', () => {
    const env = {} as NodeJS.ProcessEnv
    expect(windowOpenDay(env)).toBe(4)
    expect(windowOpenHour(env)).toBe(16)
    expect(windowCloseDay(env)).toBe(5)
    expect(windowCloseHour(env)).toBe(8)
  })

  it('honours valid overrides and falls back on invalid ones', () => {
    expect(windowOpenDay({ MONEY_WINDOW_OPEN_DAY: 'wed' } as never)).toBe(3)
    expect(windowOpenDay({ MONEY_WINDOW_OPEN_DAY: 'someday' } as never)).toBe(4)
    expect(windowCloseDay({ MONEY_WINDOW_CLOSE_DAY: 'SAT' } as never)).toBe(6)
    expect(windowOpenHour({ MONEY_WINDOW_OPEN_HOUR: '0' } as never)).toBe(0)
    expect(windowOpenHour({ MONEY_WINDOW_OPEN_HOUR: '23' } as never)).toBe(23)
    expect(windowOpenHour({ MONEY_WINDOW_OPEN_HOUR: '24' } as never)).toBe(16)
    expect(windowOpenHour({ MONEY_WINDOW_OPEN_HOUR: '-1' } as never)).toBe(16)
    expect(windowCloseHour({ MONEY_WINDOW_CLOSE_HOUR: 'x' } as never)).toBe(8)
  })

  it('applies overridden bounds to the window itself', () => {
    const env = { MONEY_WINDOW_OPEN_DAY: 'WED', MONEY_WINDOW_OPEN_HOUR: '9', MONEY_WINDOW_CLOSE_DAY: 'WED', MONEY_WINDOW_CLOSE_HOUR: '17' } as never
    // Wed 2026-10-21 09:00 EDT = 13:00Z
    expect(windowOpen(new Date('2026-10-21T12:59:00Z'), env)).toBe(false)
    expect(windowOpen(new Date('2026-10-21T13:00:00Z'), env)).toBe(true)
    expect(windowOpen(new Date('2026-10-21T20:59:00Z'), env)).toBe(true)
    expect(windowOpen(new Date('2026-10-21T21:00:00Z'), env)).toBe(false)
  })

  it('handles a window that wraps the end of the week', () => {
    const env = { MONEY_WINDOW_OPEN_DAY: 'SAT', MONEY_WINDOW_OPEN_HOUR: '12', MONEY_WINDOW_CLOSE_DAY: 'MON', MONEY_WINDOW_CLOSE_HOUR: '6' } as never
    expect(windowOpen(new Date('2026-10-25T16:00:00Z'), env)).toBe(true) // Sunday noon EDT
    expect(windowOpen(new Date('2026-10-28T16:00:00Z'), env)).toBe(false) // Wednesday
  })
})

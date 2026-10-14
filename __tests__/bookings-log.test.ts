/**
 * The log book's filter construction and paging clamps.
 *
 * buildWhere is exported precisely so these are testable without Postgres:
 * blank-string and date-window handling is where a filter quietly matches
 * every row while looking like it is working.
 */
import {
  BOOKING_LOG_MAX_PAGE_SIZE,
  BOOKING_LOG_PAGE_SIZE,
  buildWhere,
  clampPage,
  clampPageSize,
} from '@/lib/analytics/bookings-log'

describe('buildWhere', () => {
  it('is empty with no filters, matching everything deliberately', () => {
    expect(buildWhere({})).toEqual({})
  })

  it('filters by status', () => {
    expect(buildWhere({ status: 'PENDING' })).toEqual({ status: 'PENDING' })
  })

  it('matches a coach display name case-insensitively', () => {
    expect(buildWhere({ coach: 'sarah' })).toEqual({
      coach: { displayName: { contains: 'sarah', mode: 'insensitive' } },
    })
  })

  it('trims a padded filter', () => {
    expect(buildWhere({ service: '  Marriage  ' })).toEqual({
      service: { title: { contains: 'Marriage', mode: 'insensitive' } },
    })
  })

  it('ignores a blank filter instead of matching the empty string', () => {
    // `contains: ''` matches every row. A filter that silently does nothing is
    // worse than no filter, because the admin believes it applied.
    expect(buildWhere({ coach: '', service: '   ' })).toEqual({})
  })

  it('builds a half-open date window', () => {
    const from = new Date('2026-10-01T00:00:00.000Z')
    const to = new Date('2026-11-01T00:00:00.000Z')
    expect(buildWhere({ from, to })).toEqual({ startAt: { gte: from, lt: to } })
  })

  it('accepts a lower bound alone', () => {
    const from = new Date('2026-10-01T00:00:00.000Z')
    expect(buildWhere({ from })).toEqual({ startAt: { gte: from } })
  })

  it('accepts an upper bound alone', () => {
    const to = new Date('2026-11-01T00:00:00.000Z')
    expect(buildWhere({ to })).toEqual({ startAt: { lt: to } })
  })

  it('drops an unparseable date rather than sending Invalid Date to Postgres', () => {
    expect(buildWhere({ from: new Date('not a date') })).toEqual({})
  })

  it('combines every filter', () => {
    const from = new Date('2026-10-01T00:00:00.000Z')
    expect(buildWhere({ status: 'CONFIRMED', coach: 'Mike', service: 'Intro', from })).toEqual({
      status: 'CONFIRMED',
      coach: { displayName: { contains: 'Mike', mode: 'insensitive' } },
      service: { title: { contains: 'Intro', mode: 'insensitive' } },
      startAt: { gte: from },
    })
  })
})

describe('clampPageSize', () => {
  it('defaults when absent or unparseable', () => {
    expect(clampPageSize(undefined)).toBe(BOOKING_LOG_PAGE_SIZE)
    expect(clampPageSize('many')).toBe(BOOKING_LOG_PAGE_SIZE)
    expect(clampPageSize(null)).toBe(BOOKING_LOG_PAGE_SIZE)
  })

  it('refuses a request for the whole table', () => {
    expect(clampPageSize(100000)).toBe(BOOKING_LOG_MAX_PAGE_SIZE)
  })

  it('refuses zero and negatives', () => {
    expect(clampPageSize(0)).toBe(BOOKING_LOG_PAGE_SIZE)
    expect(clampPageSize(-5)).toBe(BOOKING_LOG_PAGE_SIZE)
  })

  it('honours a sensible size', () => {
    expect(clampPageSize(25)).toBe(25)
  })

  it('floors a fractional size', () => {
    expect(clampPageSize(25.9)).toBe(25)
  })
})

describe('clampPage', () => {
  it('defaults to the first page', () => {
    expect(clampPage(undefined)).toBe(1)
    expect(clampPage(0)).toBe(1)
    expect(clampPage(-3)).toBe(1)
    expect(clampPage('abc')).toBe(1)
  })

  it('honours a real page number', () => {
    expect(clampPage('4')).toBe(4)
  })
})

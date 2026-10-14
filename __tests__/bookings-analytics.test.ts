/**
 * The bookings analytics boundary.
 *
 * Two of these are the slice's pinned review items, and they are the reason
 * this module exists rather than a handful of groupBy calls in a page:
 *
 * 1. A coach with fewer than eleven bookings must be WITHHELD, not rendered
 *    as a confident rate from two samples.
 * 2. A rate must not be computed across a suppressed bucket, which would hand
 *    back the number suppression just withheld.
 */
import { MIN_COHORT_SIZE, suppressSmallCells } from '@/lib/analytics/suppression'
import {
  deriveRates,
  describeBookingQuery,
  listBookingQueries,
  rateFrom,
  type BookingQueryResult,
} from '@/lib/analytics/bookings'

function result(
  query: string,
  raw: { key: string; count: number }[]
): BookingQueryResult {
  const buckets = suppressSmallCells(raw)
  return {
    query,
    description: 'test',
    dimension: 'test',
    buckets,
    suppression: {
      total: buckets.length,
      withheld: buckets.filter((b) => b.suppressed).length,
    },
  }
}

describe('the query registry', () => {
  it('exposes a fixed, named set', () => {
    const names = listBookingQueries()
    expect(names.length).toBeGreaterThan(5)
    expect(new Set(names).size).toBe(names.length)
  })

  it('describes every query it lists', () => {
    for (const name of listBookingQueries()) {
      const { description, dimension } = describeBookingQuery(name)
      expect(description.length).toBeGreaterThan(10)
      expect(dimension.trim()).not.toBe('')
    }
  })

  it('refuses a query name that is not in the registry', () => {
    expect(() => describeBookingQuery('drop_everything')).toThrow(/Unknown bookings query/)
  })

  it('covers demand, delivery and timing -- the fine-grained part of the brief', () => {
    const names = listBookingQueries()
    expect(names).toContain('requests_by_status_month')
    expect(names).toContain('requests_by_weekday')
    expect(names).toContain('requests_by_hour')
    expect(names).toContain('requests_by_service')
    expect(names).toContain('requests_by_coach')
    expect(names).toContain('time_to_decision')
    expect(names).toContain('request_lead_time')
    expect(names).toContain('appointment_outcomes')
    expect(names).toContain('appointment_origin')
  })
})

describe('a coach below the cohort floor (review focus 1)', () => {
  it('is withheld rather than reported', () => {
    const res = result('requests_by_coach', [
      { key: 'Dr Sarah', count: 2 },
      { key: 'Pastor Mike', count: 40 },
      { key: 'Grace O', count: 35 },
    ])
    const sarah = res.buckets.find((b) => b.key === 'Dr Sarah')!
    expect(sarah.suppressed).toBe(true)
    expect(sarah.count).toBeNull()
  })

  it('keeps the withheld bucket in the result, so it does not read as "none"', () => {
    const res = result('requests_by_coach', [
      { key: 'Dr Sarah', count: 2 },
      { key: 'Pastor Mike', count: 40 },
      { key: 'Grace O', count: 35 },
    ])
    expect(res.buckets.map((b) => b.key)).toContain('Dr Sarah')
    expect(res.suppression.withheld).toBeGreaterThan(0)
  })

  it('withholds a second bucket too, so the first cannot be recovered by subtraction', () => {
    // Complementary suppression. With only "Dr Sarah" hidden, her count is
    // the total minus the two visible coaches.
    const res = result('requests_by_coach', [
      { key: 'Dr Sarah', count: 2 },
      { key: 'Pastor Mike', count: 40 },
      { key: 'Grace O', count: 35 },
    ])
    expect(res.buckets.filter((b) => b.suppressed).length).toBeGreaterThanOrEqual(2)
  })

  it('reports a coach at or above the floor', () => {
    const res = result('requests_by_coach', [
      { key: 'Pastor Mike', count: MIN_COHORT_SIZE },
      { key: 'Grace O', count: 40 },
    ])
    for (const bucket of res.buckets) {
      expect(bucket.suppressed).toBe(false)
    }
  })
})

describe('rateFrom (review focus 2)', () => {
  const visible = result('request_outcomes', [
    { key: 'CONFIRMED', count: 60 },
    { key: 'DECLINED', count: 25 },
    { key: 'WITHDRAWN', count: 15 },
  ])

  it('computes a rate when every input is visible', () => {
    expect(rateFrom(visible, ['CONFIRMED'], ['CONFIRMED', 'DECLINED', 'WITHDRAWN'])).toBeCloseTo(0.6)
  })

  it('sums several numerator keys', () => {
    expect(
      rateFrom(visible, ['DECLINED', 'WITHDRAWN'], ['CONFIRMED', 'DECLINED', 'WITHDRAWN'])
    ).toBeCloseTo(0.4)
  })

  it('returns null, not a number, when the numerator was withheld', () => {
    const thin = result('request_outcomes', [
      { key: 'CONFIRMED', count: 3 },
      { key: 'DECLINED', count: 40 },
      { key: 'WITHDRAWN', count: 30 },
    ])
    expect(rateFrom(thin, ['CONFIRMED'], ['CONFIRMED', 'DECLINED', 'WITHDRAWN'])).toBeNull()
  })

  it('returns null when any denominator bucket was withheld', () => {
    const thin = result('request_outcomes', [
      { key: 'CONFIRMED', count: 40 },
      { key: 'DECLINED', count: 30 },
      { key: 'WITHDRAWN', count: 2 },
    ])
    expect(rateFrom(thin, ['CONFIRMED'], ['CONFIRMED', 'DECLINED', 'WITHDRAWN'])).toBeNull()
  })

  it('returns null rather than dividing by zero on an empty result', () => {
    expect(rateFrom(result('request_outcomes', []), ['CONFIRMED'], ['CONFIRMED'])).toBeNull()
  })

  it('returns null when the numerator key is absent entirely', () => {
    // No CONFIRMED rows at all is "no data for this", not "zero per cent of a
    // denominator we do have" -- and the key being missing is indistinguishable
    // from a bucket we never saw.
    const noneConfirmed = result('request_outcomes', [
      { key: 'DECLINED', count: 40 },
      { key: 'WITHDRAWN', count: 30 },
    ])
    expect(rateFrom(noneConfirmed, ['CONFIRMED'], ['DECLINED', 'WITHDRAWN'])).toBeNull()
  })
})

describe('deriveRates', () => {
  it('derives all four headline rates from visible data', () => {
    const rates = deriveRates([
      result('request_outcomes', [
        { key: 'CONFIRMED', count: 60 },
        { key: 'DECLINED', count: 25 },
        { key: 'WITHDRAWN', count: 15 },
      ]),
      result('appointment_outcomes', [
        { key: 'COMPLETED', count: 70 },
        { key: 'SCHEDULED', count: 20 },
        { key: 'CANCELLED', count: 15 },
      ]),
    ])
    expect(rates.confirmation).toBeCloseTo(0.6)
    expect(rates.decline).toBeCloseTo(0.25)
    expect(rates.withdrawal).toBeCloseTo(0.15)
    expect(rates.completion).toBeCloseTo(70 / 105)
  })

  it('returns nulls when the panels are missing rather than throwing', () => {
    expect(deriveRates([])).toEqual({
      confirmation: null,
      decline: null,
      withdrawal: null,
      completion: null,
    })
  })

  it('withholds every rate on a platform too small to report', () => {
    const rates = deriveRates([
      result('request_outcomes', [
        { key: 'CONFIRMED', count: 3 },
        { key: 'DECLINED', count: 1 },
      ]),
      result('appointment_outcomes', [{ key: 'COMPLETED', count: 2 }]),
    ])
    expect(rates.confirmation).toBeNull()
    expect(rates.decline).toBeNull()
    expect(rates.completion).toBeNull()
  })
})

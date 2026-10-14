import {
  medianMinutes,
  RESPONSE_TIME_THREAD_FLOOR,
} from '@/lib/presence/response-time'

describe('medianMinutes', () => {
  it('REGRESSION: withholds below the thread floor rather than reporting one sample', () => {
    // A confident number from one thread is worse than no number.
    expect(medianMinutes([12])).toBeNull()
    expect(medianMinutes([12, 20])).toBeNull()
    expect(medianMinutes([])).toBeNull()
  })

  it('reports once there are enough threads', () => {
    expect(RESPONSE_TIME_THREAD_FLOOR).toBe(3)
    expect(medianMinutes([10, 20, 30])).toBe(20)
  })

  it('REGRESSION: is a median, not a mean -- one holiday absence cannot define a year', () => {
    // The mean of these is 2887; the median is 30.
    expect(medianMinutes([10, 20, 30, 40, 14_335])).toBe(30)
  })

  it('averages the two middle samples on an even count', () => {
    expect(medianMinutes([10, 20, 30, 40])).toBe(25)
  })

  it('does not care about input order', () => {
    expect(medianMinutes([30, 10, 20])).toBe(20)
  })

  it('rounds to a whole minute', () => {
    expect(Number.isInteger(medianMinutes([1, 2, 4]) as number)).toBe(true)
  })
})

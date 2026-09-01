import { splitPackage } from '@/lib/pricing/packages'

describe('splitPackage', () => {
  it('divides evenly when it can', () => {
    expect(splitPackage(60000, 6)).toEqual([10000, 10000, 10000, 10000, 10000, 10000])
  })

  it('gives the remainder to the last session', () => {
    // 10000 / 3 = 3333.33; the last session carries the extra cent.
    expect(splitPackage(10000, 3)).toEqual([3333, 3333, 3334])
  })

  it('the parts always sum to the total', () => {
    for (let total = 0; total <= 3000; total += 7) {
      for (const n of [1, 2, 3, 4, 6, 8, 12]) {
        const parts = splitPackage(total, n)
        expect(parts).toHaveLength(n)
        expect(parts.reduce((a, b) => a + b, 0)).toBe(total)
        for (const p of parts) expect(p).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('handles a free package', () => {
    expect(splitPackage(0, 4)).toEqual([0, 0, 0, 0])
  })

  it('handles a single-session package', () => {
    expect(splitPackage(12345, 1)).toEqual([12345])
  })

  it('handles a total smaller than the session count', () => {
    // 2 cents across 5 sessions: four get nothing, the last gets both.
    expect(splitPackage(2, 5)).toEqual([0, 0, 0, 0, 2])
  })

  it('rejects a nonsensical session count', () => {
    expect(() => splitPackage(1000, 0)).toThrow()
    expect(() => splitPackage(1000, -1)).toThrow()
    expect(() => splitPackage(1000, 2.5)).toThrow()
  })

  it('rejects non-integer money', () => {
    expect(() => splitPackage(1000.5, 2)).toThrow()
  })
})

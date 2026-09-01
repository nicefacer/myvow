import { hashScope } from '@/lib/escrow/scope'

describe('hashScope', () => {
  it('is stable', () => {
    expect(hashScope('a', 'b')).toBe(hashScope('a', 'b'))
  })

  it('produces a 64-character hex digest', () => {
    expect(hashScope('a', 'b')).toMatch(/^[0-9a-f]{64}$/)
  })

  it('changes when the deliverables change', () => {
    expect(hashScope('four sessions', 'no legal advice')).not.toBe(
      hashScope('three sessions', 'no legal advice')
    )
  })

  it('changes when only the exclusions change', () => {
    expect(hashScope('four sessions', 'no legal advice')).not.toBe(
      hashScope('four sessions', 'no legal or financial advice')
    )
  })

  // Without a separator, ("ab","c") and ("a","bc") would collide, and a
  // counselor could move a promise into the exclusions without the hash moving.
  it('does not collide when text moves across the boundary', () => {
    expect(hashScope('ab', 'c')).not.toBe(hashScope('a', 'bc'))
  })
})

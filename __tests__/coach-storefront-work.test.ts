/**
 * The storefront work record's emptiness contract.
 *
 * This one rule is why WORK could be added to the canonical fallback order
 * without changing every already-published storefront: a coach with no work
 * renders no section, not an empty box. If this test fails, every existing
 * public coach page has grown a panel nobody asked for.
 */
import { EMPTY_WORK, workRecordIsEmpty } from '@/lib/coach-storefront/work'

describe('workRecordIsEmpty', () => {
  it('is empty for a brand-new coach', () => {
    expect(workRecordIsEmpty(EMPTY_WORK)).toBe(true)
  })

  it('is not empty once there is a session in progress', () => {
    expect(workRecordIsEmpty({ inProgress: 1, completed: 0, clientsServed: 0 })).toBe(false)
  })

  it('is not empty once there is completed work', () => {
    expect(workRecordIsEmpty({ inProgress: 0, completed: 1, clientsServed: 1 })).toBe(false)
  })

  it('ignores clientsServed on its own', () => {
    // clientsServed is derived from completed appointments, so it cannot
    // exceed zero while completed is zero. If it somehow does, the section
    // stays hidden rather than rendering a lone unexplained number.
    expect(workRecordIsEmpty({ inProgress: 0, completed: 0, clientsServed: 4 })).toBe(true)
  })
})

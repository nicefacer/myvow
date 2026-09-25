import { requiresReentry, REENTRY_WINDOW_MS, LOCKED_STATUSES } from '@/lib/reentry'

const NOW = 1_700_000_000_000

describe('requiresReentry', () => {
  it('is false for an active conversation', () => {
    expect(requiresReentry({ status: 'ACTIVE' }, NOW - 1000, NOW)).toBe(false)
  })

  // An active thread is not gated even with no assertion at all: the passkey
  // tap is the price of reopening something the user fled, not of ordinary use.
  it('is false for an active conversation with no assertion', () => {
    expect(requiresReentry({ status: 'ACTIVE' }, null, NOW)).toBe(false)
  })

  it('is true for a suspended conversation with no recent assertion', () => {
    expect(requiresReentry({ status: 'SUSPENDED_BY_USER' }, null, NOW)).toBe(true)
  })

  it('is false when the passkey assertion is inside the window', () => {
    expect(requiresReentry({ status: 'SUSPENDED_BY_USER' }, NOW - 1000, NOW)).toBe(false)
  })

  it('is true when the assertion has aged out', () => {
    expect(requiresReentry({ status: 'SUSPENDED_BY_USER' }, NOW - REENTRY_WINDOW_MS - 1, NOW)).toBe(
      true
    )
  })

  it('is false exactly on the window boundary', () => {
    expect(requiresReentry({ status: 'SUSPENDED_BY_USER' }, NOW - REENTRY_WINDOW_MS, NOW)).toBe(
      false
    )
  })

  it('is false when there is no conversation to protect', () => {
    expect(requiresReentry(null, null, NOW)).toBe(false)
  })

  // A clock skew or a forged future timestamp must not open the gate wider
  // than the window.
  it('is false for an assertion timestamped in the future', () => {
    expect(requiresReentry({ status: 'SUSPENDED_BY_USER' }, NOW + 10_000, NOW)).toBe(false)
  })

  it('declares a window short enough to matter', () => {
    expect(REENTRY_WINDOW_MS).toBeLessThanOrEqual(15 * 60 * 1000)
  })
})

// The panic control and the safety lock close the same door; the same passkey
// opens it.
describe('safety lock', () => {
  it('gates a conversation the safety pipeline locked', () => {
    expect(requiresReentry({ status: 'LOCKED_BY_SAFETY' }, null, NOW)).toBe(true)
  })

  it('opens after a fresh passkey assertion', () => {
    expect(requiresReentry({ status: 'LOCKED_BY_SAFETY' }, NOW - 1000, NOW)).toBe(false)
  })

  it('re-gates once the assertion ages out', () => {
    expect(requiresReentry({ status: 'LOCKED_BY_SAFETY' }, NOW - REENTRY_WINDOW_MS - 1, NOW)).toBe(
      true
    )
  })

  it('names both closed states', () => {
    expect(LOCKED_STATUSES).toEqual(['SUSPENDED_BY_USER', 'LOCKED_BY_SAFETY'])
  })
})

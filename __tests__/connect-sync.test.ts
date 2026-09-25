import { derivePayoutsEnabled } from '@/lib/escrow/connect-sync'

describe('derivePayoutsEnabled', () => {
  it('is true only when Stripe reports both capabilities', () => {
    expect(derivePayoutsEnabled({ chargesEnabled: true, payoutsEnabled: true })).toBe(true)
  })

  it('is false when either capability is missing', () => {
    expect(derivePayoutsEnabled({ chargesEnabled: true, payoutsEnabled: false })).toBe(false)
    expect(derivePayoutsEnabled({ chargesEnabled: false, payoutsEnabled: true })).toBe(false)
    expect(derivePayoutsEnabled({ chargesEnabled: false, payoutsEnabled: false })).toBe(false)
  })

  it('can go back to false, so a restricted account is not permanently trusted', () => {
    const wasReady = derivePayoutsEnabled({ chargesEnabled: true, payoutsEnabled: true })
    const nowRestricted = derivePayoutsEnabled({ chargesEnabled: true, payoutsEnabled: false })
    expect(wasReady).toBe(true)
    expect(nowRestricted).toBe(false)
  })
})

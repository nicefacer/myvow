import { mintInviteToken, canAdminister, confersMembership } from '@/lib/church/membership'

describe('mintInviteToken', () => {
  it('is 64 hex characters, from 32 random bytes', () => {
    expect(mintInviteToken()).toMatch(/^[0-9a-f]{64}$/)
  })

  it('does not repeat', () => {
    const seen = new Set(Array.from({ length: 500 }, () => mintInviteToken()))
    expect(seen.size).toBe(500)
  })
})

describe('canAdminister', () => {
  it('allows an admin', () => {
    expect(canAdminister('ADMIN')).toBe(true)
  })

  // A leader helps run the congregation but does not control the roster.
  it('refuses a leader and a member', () => {
    expect(canAdminister('LEADER')).toBe(false)
    expect(canAdminister('MEMBER')).toBe(false)
  })
})

describe('confersMembership', () => {
  it('only an accepted membership counts', () => {
    expect(confersMembership('ACTIVE')).toBe(true)
  })

  // An invitation somebody never accepted is not an affiliation.
  it('an invitation confers nothing', () => {
    expect(confersMembership('INVITED')).toBe(false)
  })

  it('a removed member confers nothing', () => {
    expect(confersMembership('REMOVED')).toBe(false)
  })
})

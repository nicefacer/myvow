import { isSafetyExemptMessage } from '@/lib/chatrestore/safety-exempt'

describe('isSafetyExemptMessage', () => {
  it('exempts a DEFINITE crisis disclosure', () => {
    expect(isSafetyExemptMessage('he hit me last night')).toBe(true)
    expect(isSafetyExemptMessage('I want to kill myself')).toBe(true)
  })

  it('exempts an AMBIGUOUS word (erring safe) even though it needs the full classifier to resolve', () => {
    expect(isSafetyExemptMessage('he keeps a gun in the house')).toBe(true)
  })

  it('exempts a help-seeking / coach-handoff request', () => {
    expect(isSafetyExemptMessage('I need to talk to someone')).toBe(true)
    expect(isSafetyExemptMessage('can you recommend a counselor')).toBe(true)
  })

  it('does not exempt an ordinary message', () => {
    expect(isSafetyExemptMessage('We had a good day today, just wanted to check in.')).toBe(false)
  })

  it('does not exempt an empty message', () => {
    expect(isSafetyExemptMessage('')).toBe(false)
  })
})

import { openTriggerMessage } from '@/lib/safety'
import { encryptToBytes } from '@/lib/encryption'

describe('openTriggerMessage', () => {
  it('prefers the sealed column', () => {
    const sealed = encryptToBytes('he hit me last night')
    expect(
      openTriggerMessage({ triggerMessage: 'stale', encryptedTriggerMessage: sealed })
    ).toBe('he hit me last night')
  })

  it('falls back to plaintext during the dual-read window', () => {
    expect(
      openTriggerMessage({ triggerMessage: 'legacy row', encryptedTriggerMessage: null })
    ).toBe('legacy row')
  })

  it('returns an empty string when a row has neither', () => {
    expect(openTriggerMessage({ triggerMessage: null, encryptedTriggerMessage: null })).toBe('')
  })

  it('round-trips text the crisis pipeline actually sees', () => {
    const message = 'he took the kids and I am scared for my life — 50/50 on calling the police'
    expect(
      openTriggerMessage({
        triggerMessage: null,
        encryptedTriggerMessage: encryptToBytes(message),
      })
    ).toBe(message)
  })
})

import {
  validateApplicationInput,
  GroupApplicationValidationError,
} from '@/lib/groups/applications'

function validOnlinePayload(overrides: Record<string, unknown> = {}) {
  return {
    groupName: 'Faithful Hearts',
    description: 'A weekly online Bible study for covenant marriages.',
    addressLine: null,
    zip: '90210',
    state: 'ca',
    mode: 'ONLINE',
    meetingSchedule: 'Tuesdays 7pm',
    meetingTimezone: 'America/Los_Angeles',
    attestedMemberCount: 5,
    attestationAccepted: true,
    programActivities: ['BIBLE_STUDY', 'PRAYER'],
    ...overrides,
  }
}

function validOfflinePayload(overrides: Record<string, unknown> = {}) {
  return {
    groupName: 'Covenant Standers of Austin',
    description: 'In-person fellowship for covenant marriages.',
    addressLine: '123 Main St',
    zip: '73301',
    state: 'TX',
    mode: 'OFFLINE',
    meetingSchedule: 'Thursdays 6:30pm',
    meetingTimezone: null,
    attestedMemberCount: 8,
    attestationAccepted: true,
    programActivities: ['PRAISE', 'SHOW_OF_LOVE'],
    ...overrides,
  }
}

describe('validateApplicationInput', () => {
  it('rejects attestation false', () => {
    expect(() => validateApplicationInput(validOnlinePayload({ attestationAccepted: false }))).toThrow(
      GroupApplicationValidationError
    )
  })

  it('rejects an attested member count below 5', () => {
    expect(() => validateApplicationInput(validOnlinePayload({ attestedMemberCount: 4 }))).toThrow(
      GroupApplicationValidationError
    )
  })

  it('rejects an empty programActivities list', () => {
    expect(() => validateApplicationInput(validOnlinePayload({ programActivities: [] }))).toThrow(
      GroupApplicationValidationError
    )
  })

  it('rejects an invalid activity outside the fixed set', () => {
    expect(() =>
      validateApplicationInput(validOnlinePayload({ programActivities: ['KARAOKE'] }))
    ).toThrow(GroupApplicationValidationError)
  })

  it('rejects an invalid state code', () => {
    expect(() => validateApplicationInput(validOnlinePayload({ state: 'ZZ' }))).toThrow(
      GroupApplicationValidationError
    )
  })

  it('rejects OFFLINE mode without an address', () => {
    expect(() =>
      validateApplicationInput(validOfflinePayload({ addressLine: null }))
    ).toThrow(GroupApplicationValidationError)
  })

  it('rejects BOTH mode without an address', () => {
    expect(() =>
      validateApplicationInput(validOfflinePayload({ mode: 'BOTH', addressLine: null }))
    ).toThrow(GroupApplicationValidationError)
  })

  it('rejects ONLINE mode that includes an address', () => {
    expect(() =>
      validateApplicationInput(validOnlinePayload({ addressLine: '123 Main St' }))
    ).toThrow(GroupApplicationValidationError)
  })

  it('accepts a valid ONLINE payload and normalizes the state to uppercase', () => {
    const result = validateApplicationInput(validOnlinePayload())
    expect(result.state).toBe('CA')
    expect(result.mode).toBe('ONLINE')
    expect(result.addressLine).toBeNull()
    expect(result.attestationAccepted).toBe(true)
  })

  it('accepts a valid OFFLINE payload', () => {
    const result = validateApplicationInput(validOfflinePayload())
    expect(result.state).toBe('TX')
    expect(result.mode).toBe('OFFLINE')
    expect(result.addressLine).toBe('123 Main St')
  })

  it('accepts a valid BOTH payload with an address', () => {
    const result = validateApplicationInput(validOfflinePayload({ mode: 'BOTH' }))
    expect(result.mode).toBe('BOTH')
    expect(result.addressLine).toBe('123 Main St')
  })

  it('accepts the ONLINE state literal for a group led from a state but meeting online', () => {
    const result = validateApplicationInput(validOnlinePayload({ state: 'ONLINE' }))
    expect(result.state).toBe('ONLINE')
  })
})

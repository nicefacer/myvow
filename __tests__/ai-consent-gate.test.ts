import { chatGateStatus } from '@/lib/ai-gate'

jest.mock('@/lib/consent', () => ({ hasActivePlatformConsent: jest.fn() }))
import { hasActivePlatformConsent } from '@/lib/consent'

beforeEach(() => jest.clearAllMocks())

describe('chatGateStatus', () => {
  it('demands authentication when there is no subject', async () => {
    expect(await chatGateStatus(null)).toEqual({ ok: false, status: 401, code: 'AUTH_REQUIRED' })
  })

  // Auth is checked first because consent is keyed on subjectId. Asking the
  // database about a null subject is both pointless and a wasted round trip.
  it('does not look up consent for an anonymous caller', async () => {
    await chatGateStatus(null)
    expect(hasActivePlatformConsent).not.toHaveBeenCalled()
  })

  it('demands consent when the subject has not acknowledged', async () => {
    ;(hasActivePlatformConsent as jest.Mock).mockResolvedValue(false)
    expect(await chatGateStatus('subj-1')).toEqual({
      ok: false,
      status: 403,
      code: 'CONSENT_REQUIRED',
    })
  })

  it('passes a consented subject', async () => {
    ;(hasActivePlatformConsent as jest.Mock).mockResolvedValue(true)
    expect(await chatGateStatus('subj-1')).toEqual({ ok: true })
  })

  it('checks consent for the subject it was given', async () => {
    ;(hasActivePlatformConsent as jest.Mock).mockResolvedValue(true)
    await chatGateStatus('subj-42')
    expect(hasActivePlatformConsent).toHaveBeenCalledWith('subj-42')
  })

  // An empty string is not a subject. Treating it as one would let a caller
  // with a blank token past the auth check.
  it('treats an empty subject id as unauthenticated', async () => {
    expect(await chatGateStatus('')).toEqual({ ok: false, status: 401, code: 'AUTH_REQUIRED' })
  })
})

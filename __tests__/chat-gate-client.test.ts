import { ChatGateError, gateRedirect } from '@/lib/chat-gate-client'

/**
 * The chat route refuses a blocked caller with a machine-readable code, and
 * the two clients must agree on what each one means. Workspace used to throw
 * on any non-OK status, so a missing disclosure, an expired session, a rate
 * limit and a server error all rendered as "That message did not go through"
 * -- which told the member nothing and hid the cause from anyone debugging.
 */
describe('gateRedirect', () => {
  it('sends an un-consented caller to the disclosure', () => {
    expect(gateRedirect({ code: 'CONSENT_REQUIRED' })).toBe('/chatrestore/consent')
  })

  it('sends a signed-out caller to sign-in, and back afterwards', () => {
    expect(gateRedirect({ code: 'AUTH_REQUIRED' })).toBe(
      '/auth/c/login?callbackUrl=/chatrestore/chat'
    )
  })

  // A rate limit, an over-long message and a firewall block all carry their own
  // wording, which the member should read rather than be redirected away from.
  it('returns null for codes that are not a redirect', () => {
    expect(gateRedirect({ code: 'RATE_LIMITED' })).toBeNull()
    expect(gateRedirect({})).toBeNull()
    expect(gateRedirect(null)).toBeNull()
    expect(gateRedirect(undefined)).toBeNull()
  })

  // Before this, NPP_REQUIRED fell through to null and the clinical gate's
  // only caller rendered the refusal as red text under role="alert" with no
  // link anywhere. The member was told to read a notice and given no way to
  // reach it, and pressing the button again repeated the sentence.
  it('sends a member who has not read the notice to the notice', () => {
    expect(gateRedirect({ code: 'NPP_REQUIRED' })).toBe('/privacy-notice?callbackUrl=%2Fcounseling')
  })

  it('carries where the member was going, so they are returned to it', () => {
    expect(gateRedirect({ code: 'NPP_REQUIRED' }, '/counseling/consent/abc-123')).toBe(
      '/privacy-notice?callbackUrl=%2Fcounseling%2Fconsent%2Fabc-123'
    )
  })

  // The callback is put into a URL here and read back out of one on the notice
  // page, so it is validated on the way in as well as on the way out. A
  // redirect built from an attacker-supplied value would be an open redirect
  // wearing our own domain.
  it('refuses to build a callback that leaves this origin', () => {
    expect(gateRedirect({ code: 'NPP_REQUIRED' }, '//evil.com')).toBe(
      '/privacy-notice?callbackUrl=%2Fcounseling'
    )
    expect(gateRedirect({ code: 'NPP_REQUIRED' }, 'https://evil.com')).toBe(
      '/privacy-notice?callbackUrl=%2Fcounseling'
    )
    expect(gateRedirect({ code: 'NPP_REQUIRED' }, '/\\evil.com')).toBe(
      '/privacy-notice?callbackUrl=%2Fcounseling'
    )
  })

  // A missing business associate agreement is not the member's to fix, and
  // there is no page they could be sent to that would help. Sending them to
  // one -- worse, to a document to sign -- would tell them they are the
  // problem. They read the server's wording instead.
  it('does not send a member anywhere when the counselor has no agreement', () => {
    expect(gateRedirect({ code: 'BAA_REQUIRED' })).toBeNull()
  })
})

/**
 * The send handler's catch sees two kinds of failure and must not confuse
 * them. A refusal carries wording written for the member; a dropped connection
 * or an unparseable body carries wording written for a developer, and showing
 * that to someone mid-crisis is worse than saying nothing specific.
 */
describe('ChatGateError', () => {
  it('is distinguishable from an ordinary failure', () => {
    expect(new ChatGateError('Please wait 30 seconds.')).toBeInstanceOf(ChatGateError)
    expect(new Error('Unexpected token < in JSON')).not.toBeInstanceOf(ChatGateError)
  })

  it('keeps the server wording intact', () => {
    expect(new ChatGateError('That message is too long.').message).toBe(
      'That message is too long.'
    )
  })
})

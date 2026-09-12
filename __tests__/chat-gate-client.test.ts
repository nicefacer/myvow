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

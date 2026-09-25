import { resolveDestination, resolveLabel } from '@/lib/portal-home'

/**
 * Where a signed-in user is sent, and what a callbackUrl is allowed to say
 * about it.
 *
 * These go through resolveDestination rather than through safeCallbackPath,
 * which has its own suite. The point is this entry point: LoginForm and
 * SignInWelcome read `callbackUrl` straight out of the query string and hand
 * it here, then push the result at the router, so a weak check inside this
 * function is an open redirect on the sign-in page no matter how good the
 * shared guard is. It used to carry its own check -- starts with '/', not
 * '//' -- which accepted `/\evil.com`.
 */
const MAIN = 'myvow.app'

/**
 * Every spelling of "another origin" that still starts with something
 * path-shaped, plus the plainly absolute ones. `new URL('/\\evil.com',
 * 'https://myvow.app')` is `https://evil.com/`: the backslash is normalised
 * into the authority position, so these are `//evil.com` by the time a browser
 * navigates.
 */
const OFF_ORIGIN = [
  '/\\evil.com',
  '\\/evil.com',
  '//evil.com',
  'https://evil.com',
  '/\\/evil.com',
  '\\\\evil.com',
  '/\tevil.com',
  '  //evil.com',
  'javascript:alert(1)',
]

describe('resolveDestination refuses an off-origin callbackUrl', () => {
  it.each(OFF_ORIGIN)('sends a member to their own dashboard instead of %j', (attack) => {
    expect(resolveDestination(MAIN, 'MEMBER', attack)).toBe('/client/dashboard')
  })

  // The portal's own default is still a default: an attacker-supplied callback
  // must not beat it, and must not be preferred to it either.
  it.each(OFF_ORIGIN)('prefers the portal fallback over %j', (attack) => {
    expect(resolveDestination(MAIN, 'MEMBER', attack, '/client/dashboard?tab=care')).toBe(
      '/client/dashboard?tab=care'
    )
  })

  // A subdomain serves exactly one dashboard, so a refused callback lands
  // there. Worth pinning separately: this branch has its own copy of the
  // check, and it is the branch a ChatRestore member goes through.
  it.each(OFF_ORIGIN)('pins a subdomain to its one dashboard despite %j', (attack) => {
    expect(resolveDestination('chatrestore.myvow.app', 'MEMBER', attack)).toBe('/app')
  })

  // The fallback is not exempt from the check. It is ours today, but it is a
  // parameter, and a caller that starts passing a request value into it must
  // not open the hole from the other side.
  it('refuses an off-origin fallback too', () => {
    expect(resolveDestination(MAIN, 'MEMBER', null, '//evil.com')).toBe('/client/dashboard')
    expect(resolveDestination(MAIN, 'MEMBER', null, '/\\evil.com')).toBe('/client/dashboard')
  })
})

describe('resolveDestination keeps the behaviour the gates rely on', () => {
  it('honours a same-origin callback', () => {
    expect(resolveDestination(MAIN, 'MEMBER', '/counseling/consent/abc')).toBe(
      '/counseling/consent/abc'
    )
  })

  it('honours a same-origin callback carrying a query and a fragment', () => {
    expect(resolveDestination(MAIN, 'MEMBER', '/counseling?tab=clinical#top')).toBe(
      '/counseling?tab=clinical#top'
    )
  })

  it('prefers the portal fallback to the role map when no callback is given', () => {
    expect(resolveDestination(MAIN, 'MEMBER', null, '/client/dashboard?tab=care')).toBe(
      '/client/dashboard?tab=care'
    )
  })

  it('falls back to the role map, then to the member dashboard', () => {
    expect(resolveDestination(MAIN, 'ADMIN', null)).toBe('/admin')
    expect(resolveDestination(MAIN, 'COACH', undefined)).toBe('/coach/provider-dashboard')
    expect(resolveDestination(MAIN, 'NOT_A_ROLE', null)).toBe('/client/dashboard')
  })

  it('keeps a callback inside the tree a subdomain serves', () => {
    expect(resolveDestination('chatrestore.myvow.app', 'MEMBER', '/app/threads/1')).toBe(
      '/app/threads/1'
    )
    expect(resolveDestination('chatrestore.myvow.app', 'MEMBER', '/app')).toBe('/app')
  })

  // Same-origin but outside the tree this host rewrites: the subdomain would
  // serve its own 404, so the one dashboard it has is the honest answer.
  it('ignores a callback outside the subdomain tree', () => {
    expect(resolveDestination('chatrestore.myvow.app', 'MEMBER', '/client/dashboard')).toBe('/app')
    // Not a prefix match on the string: /appointments is not inside /app.
    expect(resolveDestination('chatrestore.myvow.app', 'MEMBER', '/appointments')).toBe('/app')
  })

  it('labels the destination by host, then by role', () => {
    expect(resolveLabel('chatrestore.myvow.app', 'MEMBER')).toBe('ChatRestore')
    expect(resolveLabel(MAIN, 'MEMBER')).toBe('Member Dashboard')
    expect(resolveLabel(MAIN, 'NOT_A_ROLE')).toBe('your dashboard')
  })
})

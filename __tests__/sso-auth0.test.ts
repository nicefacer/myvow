/**
 * Enterprise SSO through Auth0, and the security line it must not cross.
 *
 * Two things matter here. The provider is env-gated, so an unconfigured
 * environment offers no SSO button that would dead-end. And -- the load-bearing
 * one -- an SSO sign-in produces an ordinary session, NOT a stepped-up one: the
 * passkey second factor the PHI routes require is satisfied only by the passkey
 * ceremony itself, never by having signed in through Auth0. If that ever
 * regresses, an SSO user would reach PHI without the second factor.
 */
export {}

const AUTH0_VARS = {
  AUTH0_CLIENT_ID: 'test-client',
  AUTH0_CLIENT_SECRET: 'test-secret',
  AUTH0_ISSUER: 'https://myvow-test.us.auth0.com',
}

function withAuth0(vars: Record<string, string | undefined>, fn: (m: typeof import('@/lib/auth')) => void) {
  const keys = Object.keys(AUTH0_VARS)
  const prior: Record<string, string | undefined> = {}
  for (const k of keys) {
    prior[k] = process.env[k]
    if (vars[k] === undefined) delete process.env[k]
    else process.env[k] = vars[k]
  }
  try {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      fn(require('@/lib/auth'))
    })
  } finally {
    for (const k of keys) {
      if (prior[k] === undefined) delete process.env[k]
      else process.env[k] = prior[k]
    }
  }
}

function providerIds(mod: typeof import('@/lib/auth')): string[] {
  return (mod.authOptions.providers as Array<{ id?: string }>).map((p) => p.id ?? '')
}

describe('Auth0 SSO provider gating', () => {
  it('is absent, and isSsoEnabled is false, when the env is unset', () => {
    withAuth0({}, (mod) => {
      expect(mod.isSsoEnabled()).toBe(false)
      expect(providerIds(mod)).not.toContain('auth0')
    })
  })

  it('is present, and isSsoEnabled is true, when all three vars are set', () => {
    withAuth0(AUTH0_VARS, (mod) => {
      expect(mod.isSsoEnabled()).toBe(true)
      expect(providerIds(mod)).toContain('auth0')
    })
  })

  it('stays off if any one of the three vars is missing', () => {
    withAuth0({ ...AUTH0_VARS, AUTH0_ISSUER: undefined }, (mod) => {
      expect(mod.isSsoEnabled()).toBe(false)
      expect(providerIds(mod)).not.toContain('auth0')
    })
  })
})

describe('SSO does not satisfy the passkey second factor', () => {
  it('an Auth0 sign-in leaves passkeyVerified false', async () => {
    await withAuth0(AUTH0_VARS, async (mod) => {
      const jwt = mod.authOptions.callbacks!.jwt!
      const token = await jwt({
        token: {},
        user: { id: 'u1', role: 'MEMBER' } as never,
        account: { provider: 'auth0' } as never,
        trigger: 'signIn',
      } as never)
      expect((token as { passkeyVerified?: boolean }).passkeyVerified).toBe(false)
    })
  })

  it('only the passkey ceremony sets passkeyVerified true', async () => {
    await withAuth0(AUTH0_VARS, async (mod) => {
      const jwt = mod.authOptions.callbacks!.jwt!
      const token = await jwt({
        token: {},
        user: { id: 'u1', role: 'MEMBER' } as never,
        account: { provider: 'passkey' } as never,
        trigger: 'signIn',
      } as never)
      expect((token as { passkeyVerified?: boolean }).passkeyVerified).toBe(true)
    })
  })

  it('a password sign-in also leaves passkeyVerified false', async () => {
    await withAuth0(AUTH0_VARS, async (mod) => {
      const jwt = mod.authOptions.callbacks!.jwt!
      const token = await jwt({
        token: {},
        user: { id: 'u1', role: 'MEMBER' } as never,
        account: { provider: 'credentials' } as never,
        trigger: 'signIn',
      } as never)
      expect((token as { passkeyVerified?: boolean }).passkeyVerified).toBe(false)
    })
  })
})

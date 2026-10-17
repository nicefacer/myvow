/**
 * Enterprise SSO through Auth0, and the security line it must not cross.
 *
 * Two things matter here. The provider is env-gated, so an unconfigured
 * environment offers no SSO button that would dead-end. And -- the load-bearing
 * one -- an SSO sign-in produces an ordinary session, NOT a verified one: the
 * emailed-code second factor the PHI routes require is satisfied only by the
 * database recording a code (or a recognised device) AFTER the session began,
 * never by having signed in through Auth0. If that ever regresses, an SSO user
 * would reach PHI without the second factor.
 *
 * Every callback assertion below is awaited. An earlier version of this file
 * passed an async function to a synchronous helper and awaited the helper's
 * undefined, so its assertions ran after the test had already finished: a
 * failure there surfaced as an unhandled rejection that killed the jest worker
 * instead of failing the test, and a pass proved nothing.
 */
export {}

const prismaFindUnique = jest.fn()
jest.mock('@/lib/prisma', () => ({
  prisma: { user: { findUnique: (...a: unknown[]) => prismaFindUnique(...a) } },
}))
jest.mock('@/lib/identity', () => ({
  getIdentity: jest.fn().mockResolvedValue({ firstName: 'Ada', lastName: 'L', email: 'a@b.test' }),
  userHasContactAddress: jest.fn().mockResolvedValue(true),
}))

const SESSION_START = 1_700_000_000_000

beforeEach(() => jest.clearAllMocks())

const AUTH0_VARS = {
  AUTH0_CLIENT_ID: 'test-client',
  AUTH0_CLIENT_SECRET: 'test-secret',
  AUTH0_ISSUER: 'https://myvow-test.us.auth0.com',
}

async function withAuth0(
  vars: Record<string, string | undefined>,
  fn: (m: typeof import('@/lib/auth')) => void | Promise<void>
): Promise<void> {
  const keys = Object.keys(AUTH0_VARS)
  const prior: Record<string, string | undefined> = {}
  for (const k of keys) {
    prior[k] = process.env[k]
    if (vars[k] === undefined) delete process.env[k]
    else process.env[k] = vars[k]
  }
  try {
    let mod: typeof import('@/lib/auth') | undefined
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      mod = require('@/lib/auth')
    })
    // Awaited inside the try, so an assertion that throws fails THIS test and
    // the env stays set for as long as the callback runs.
    await fn(mod!)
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
  it('is absent, and isSsoEnabled is false, when the env is unset', async () => {
    await withAuth0({}, (mod) => {
      expect(mod.isSsoEnabled()).toBe(false)
      expect(providerIds(mod)).not.toContain('auth0')
    })
  })

  it('is present, and isSsoEnabled is true, when all three vars are set', async () => {
    await withAuth0(AUTH0_VARS, (mod) => {
      expect(mod.isSsoEnabled()).toBe(true)
      expect(providerIds(mod)).toContain('auth0')
    })
  })

  it('stays off if any one of the three vars is missing', async () => {
    await withAuth0({ ...AUTH0_VARS, AUTH0_ISSUER: undefined }, (mod) => {
      expect(mod.isSsoEnabled()).toBe(false)
      expect(providerIds(mod)).not.toContain('auth0')
    })
  })
})

describe('SSO does not satisfy the code second factor', () => {
  it('an Auth0 sign-in leaves loginVerified false', async () => {
    await withAuth0(AUTH0_VARS, async (mod) => {
      const jwt = mod.authOptions.callbacks!.jwt!
      const token = await jwt({
        token: {},
        user: { id: 'u1', role: 'MEMBER' } as never,
        account: { provider: 'auth0' } as never,
        trigger: 'signIn',
      } as never)
      expect((token as { loginVerified?: boolean }).loginVerified).toBe(false)
    })
  })

  it('a password sign-in also leaves loginVerified false', async () => {
    await withAuth0(AUTH0_VARS, async (mod) => {
      const jwt = mod.authOptions.callbacks!.jwt!
      const token = await jwt({
        token: {},
        user: { id: 'u1', role: 'MEMBER' } as never,
        account: { provider: 'credentials' } as never,
        trigger: 'signIn',
      } as never)
      expect((token as { loginVerified?: boolean }).loginVerified).toBe(false)
    })
  })

  it('an SSO session that refreshes with no verification on record stays unverified', async () => {
    prismaFindUnique.mockResolvedValue({ loginVerifiedAt: null })
    await withAuth0(AUTH0_VARS, async (mod) => {
      const jwt = mod.authOptions.callbacks!.jwt!
      const token = await jwt({
        token: { id: 'u1', loginAt: SESSION_START, loginVerified: false },
        trigger: 'update',
      } as never)
      expect((token as { loginVerified?: boolean }).loginVerified).toBe(false)
    })
  })

  it('only a code verified after the session began upgrades it', async () => {
    prismaFindUnique.mockResolvedValue({ loginVerifiedAt: new Date(SESSION_START + 1000) })
    await withAuth0(AUTH0_VARS, async (mod) => {
      const jwt = mod.authOptions.callbacks!.jwt!
      const token = await jwt({
        token: { id: 'u1', loginAt: SESSION_START, loginVerified: false },
        trigger: 'update',
      } as never)
      expect((token as { loginVerified?: boolean }).loginVerified).toBe(true)
    })
  })
})

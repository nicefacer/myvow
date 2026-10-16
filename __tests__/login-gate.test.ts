import { authOptions } from '@/lib/auth'

const prismaFindUnique = jest.fn()
jest.mock('@/lib/prisma', () => ({
  prisma: { user: { findUnique: (...a: unknown[]) => prismaFindUnique(...a) } },
}))
jest.mock('@/lib/identity', () => ({
  getIdentity: jest.fn().mockResolvedValue({ firstName: 'Ada', lastName: 'L', email: 'a@b.test' }),
  userHasContactAddress: jest.fn().mockResolvedValue(true),
}))

const jwt = authOptions.callbacks!.jwt!
const LOGIN_AT = 1_700_000_000_000

beforeEach(() => jest.clearAllMocks())

describe('the login factor on the token', () => {
  it('is false for a fresh password sign-in', async () => {
    const token = await jwt({
      token: {},
      user: { id: 'u1', role: 'MEMBER' } as never,
      account: { provider: 'credentials' } as never,
      trigger: 'signIn',
    } as never)
    expect((token as Record<string, unknown>).loginVerified).toBe(false)
  })

  // An SSO sign-in authenticates who someone is; it does not stand in for the
  // second factor the PHI routes require.
  it('is false for an SSO sign-in', async () => {
    const token = await jwt({
      token: {},
      user: { id: 'u1', role: 'MEMBER' } as never,
      account: { provider: 'auth0' } as never,
      trigger: 'signIn',
    } as never)
    expect((token as Record<string, unknown>).loginVerified).toBe(false)
  })

  it('upgrades on refresh when the database says verification followed this login', async () => {
    prismaFindUnique.mockResolvedValue({ loginVerifiedAt: new Date(LOGIN_AT + 1000) })
    const token = await jwt({
      token: { id: 'u1', loginAt: LOGIN_AT, loginVerified: false },
      trigger: 'update',
    } as never)
    expect((token as Record<string, unknown>).loginVerified).toBe(true)
  })

  // The forgery the database check exists to refuse: a stamp from a PREVIOUS
  // session must not upgrade this one.
  it('refuses a stamp older than this login', async () => {
    prismaFindUnique.mockResolvedValue({ loginVerifiedAt: new Date(LOGIN_AT - 1000) })
    const token = await jwt({
      token: { id: 'u1', loginAt: LOGIN_AT, loginVerified: false },
      trigger: 'update',
    } as never)
    expect((token as Record<string, unknown>).loginVerified).toBe(false)
  })

  it('refuses when there is no stamp at all', async () => {
    prismaFindUnique.mockResolvedValue({ loginVerifiedAt: null })
    const token = await jwt({
      token: { id: 'u1', loginAt: LOGIN_AT, loginVerified: false },
      trigger: 'update',
    } as never)
    expect((token as Record<string, unknown>).loginVerified).toBe(false)
  })

  // CredentialsProvider reports id 'credentials' at the top level whatever id
  // it was given; the id passed to it lives under `options`. Reading only the
  // top level would pass with the passkey provider still registered.
  it('does not offer a passkey provider any more', () => {
    const ids = authOptions.providers.flatMap((p) => {
      const provider = p as { id?: string; options?: { id?: string } }
      return [provider.id, provider.options?.id]
    })
    expect(ids).not.toContain('passkey')
  })

  it('leaves the password credentials provider as the only credentials provider', () => {
    const credentials = authOptions.providers.filter(
      (p) => (p as { type?: string }).type === 'credentials'
    )
    expect(credentials).toHaveLength(1)
  })
})

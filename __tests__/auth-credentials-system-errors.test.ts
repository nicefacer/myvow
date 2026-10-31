/**
 * The credentials provider's authorize(): a system failure is not a refusal.
 *
 * This exists because of a real incident. A stale port forward left Postgres
 * unreachable, every `prisma.user.findUnique` threw, and authorize() caught it
 * and returned null -- which NextAuth reports as CredentialsSignin, which the
 * login form renders as "That email and password combination was not
 * recognised". The database was down and the app told members their password
 * was wrong. The outage was debugged as an auth bug for exactly that reason.
 *
 * So the contract tested here has two halves, and the second is what makes the
 * first safe:
 *
 *   - A genuine authentication failure still returns null. Unknown address,
 *     deactivated account and wrong password are deliberately
 *     INDISTINGUISHABLE from each other, because telling them apart is user
 *     enumeration.
 *   - An unexpected failure rejects with the literal message
 *     'ServiceUnavailable'. NextAuth v4 puts a thrown error's message into
 *     `?error=` on the redirect, and the client's signIn() hands it back as
 *     res.error -- so this string is a WIRE VALUE shared with the login form,
 *     asserted literally here and literally there. A fixed token, never the
 *     underlying error, because this reaches the browser and the real message
 *     can carry a database host or DSN.
 *
 * Failing closed is unchanged either way: nothing here lets anyone in. The
 * only thing that changes is whether the member is told the truth.
 */
jest.mock('@/lib/prisma', () => ({
  prisma: { user: { findUnique: jest.fn() } },
}))
jest.mock('@/lib/identity', () => ({
  getIdentity: jest.fn(),
  userHasContactAddress: jest.fn(async () => true),
}))
jest.mock('@auth/prisma-adapter', () => ({ PrismaAdapter: () => ({}) }))
jest.mock('bcryptjs', () => ({ compare: jest.fn(), hash: jest.fn() }))

import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getIdentity } from '@/lib/identity'
import bcrypt from 'bcryptjs'

type Authorize = (credentials: Record<string, string> | undefined) => Promise<unknown>

/**
 * This app's authorize(), which lives on the provider's `options`.
 *
 * CredentialsProvider() returns `authorize: () => null` as a PLACEHOLDER and
 * passes the configured object through untouched on `options`; NextAuth core
 * merges the two when it builds its provider list. Reading the top-level
 * property therefore gets the placeholder, which returns null synchronously --
 * and every "returns null" assertion below would pass against it without ever
 * reaching this repository's code.
 *
 * Both lookups are asserted rather than defaulted, so a change in that shape
 * fails this helper loudly instead of quietly emptying the suite.
 */
function authorize(): Authorize {
  const provider = (authOptions.providers as unknown as Array<Record<string, unknown>>).find(
    (p) => p.id === 'credentials'
  )
  if (!provider) throw new Error('no credentials provider is configured')

  const configured = (provider.options as { authorize?: unknown } | undefined)?.authorize
  if (typeof configured !== 'function') {
    throw new Error('the credentials provider has no authorize() on its options')
  }
  return configured as Authorize
}

const findUnique = prisma.user.findUnique as jest.Mock
const compare = bcrypt.compare as unknown as jest.Mock
const identity = getIdentity as jest.Mock

const GOOD = { email: 'member@example.invalid', password: 'hunter2hunter2' }

const ACTIVE_USER = {
  id: 'user-1',
  email: GOOD.email,
  password: '$2a$12$hashed',
  role: 'MEMBER',
  avatar: null,
  isActive: true,
}

beforeEach(() => {
  jest.clearAllMocks()
  identity.mockResolvedValue({ firstName: 'Dana', lastName: 'Reed' })
  // Silenced because these paths log on purpose; an unexpected log would
  // otherwise scroll past unnoticed in a 450-file run.
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('authorize(): a refusal is null', () => {
  it('returns null when no credentials are supplied at all', async () => {
    await expect(authorize()(undefined)).resolves.toBeNull()
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('returns null for an address with no account', async () => {
    findUnique.mockResolvedValue(null)
    await expect(authorize()(GOOD)).resolves.toBeNull()
  })

  it('returns null for a deactivated account', async () => {
    findUnique.mockResolvedValue({ ...ACTIVE_USER, isActive: false })
    await expect(authorize()(GOOD)).resolves.toBeNull()
  })

  it('returns null for the wrong password', async () => {
    findUnique.mockResolvedValue(ACTIVE_USER)
    compare.mockResolvedValue(false)
    await expect(authorize()(GOOD)).resolves.toBeNull()
  })

  it('signs in a member whose password is right', async () => {
    findUnique.mockResolvedValue(ACTIVE_USER)
    compare.mockResolvedValue(true)
    await expect(authorize()(GOOD)).resolves.toMatchObject({
      id: 'user-1',
      email: GOOD.email,
      name: 'Dana Reed',
      role: 'MEMBER',
    })
  })
})

describe('authorize(): a system failure is not a refusal', () => {
  /** What Prisma throws when it cannot reach the database at all. */
  function unreachable(): Error {
    const err = new Error('Can\'t reach database server at `localhost:5433`')
    err.name = 'PrismaClientInitializationError'
    return err
  }

  it('rejects with ServiceUnavailable when the database is unreachable', async () => {
    findUnique.mockRejectedValue(unreachable())
    await expect(authorize()(GOOD)).rejects.toThrow('ServiceUnavailable')
  })

  it('does NOT report an outage as a rejected password', async () => {
    findUnique.mockRejectedValue(unreachable())
    // The whole point: null is what the form renders as "not recognised".
    await expect(authorize()(GOOD)).rejects.toBeInstanceOf(Error)
  })

  it('never puts the underlying error on the wire', async () => {
    findUnique.mockRejectedValue(unreachable())
    // The real message names the database host; this one reaches the browser.
    await expect(authorize()(GOOD)).rejects.toThrow(/^ServiceUnavailable$/)
  })

  it('rejects when the sealed identity will not open, despite a right password', async () => {
    // A decryption failure after a CORRECT password is the sharpest case: the
    // member typed the right thing and was told they had not.
    findUnique.mockResolvedValue(ACTIVE_USER)
    compare.mockResolvedValue(true)
    identity.mockRejectedValue(new Error('Unsupported state or unable to authenticate data'))
    await expect(authorize()(GOOD)).rejects.toThrow('ServiceUnavailable')
  })

  it('still logs the real error for the operator', async () => {
    const err = unreachable()
    findUnique.mockRejectedValue(err)
    await expect(authorize()(GOOD)).rejects.toThrow('ServiceUnavailable')
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('[auth]'), err)
  })
})

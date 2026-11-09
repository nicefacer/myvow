/**
 * POST /api/auth/register -- what the caller is told when the server breaks.
 *
 * The route had no error handling at all. When Postgres became unreachable the
 * Prisma error escaped the handler, Next returned its default 500 with an
 * EMPTY body, and the register page -- which reads `data.error` and falls back
 * to a bare string -- could only say "Registration failed." No status worth
 * acting on, no sentence worth reading, nothing in the response naming the
 * cause.
 *
 * So two things are asserted here, and the body matters as much as the status:
 *
 *   - An unreachable database is 503 with a sentence that says to try again.
 *     It is a transient condition and the caller should be told so.
 *   - Any other unexpected failure is 500, still as JSON. A bug is not
 *     something to retry in a moment, so it must not claim to be.
 *
 * Both answers are generic by construction. The underlying error is logged and
 * never returned: a Prisma message can carry the database host, the DSN or a
 * column list, and this body goes to an unauthenticated caller.
 */
jest.mock('@/lib/prisma', () => ({
  prisma: { user: { findUnique: jest.fn(), create: jest.fn() } },
}))
jest.mock('@/lib/cap', () => ({ verifyCapToken: jest.fn(async () => ({ success: true })) }))
jest.mock('@/lib/rate-limit', () => ({ rateLimit: jest.fn(() => ({ success: true })) }))
jest.mock('@/lib/identity', () => ({ sealIdentity: jest.fn() }))
jest.mock('@/lib/audit', () => ({ logAudit: jest.fn() }))
jest.mock('@/lib/tokens', () => ({ createToken: jest.fn(async () => 'tok') }))
jest.mock('@/lib/email', () => ({
  sendVerificationEmail: jest.fn(),
  sendWelcomeEmail: jest.fn(),
}))
jest.mock('@/lib/referrals', () => ({ recordReferralConversion: jest.fn() }))
jest.mock('@/lib/friends/referral-onboarding', () => ({ linkReferredFriend: jest.fn() }))
jest.mock('@/lib/residency/regions', () => ({ regionForCountry: jest.fn(() => 'US_EAST') }))

import { prisma } from '@/lib/prisma'
import { sealIdentity } from '@/lib/identity'
import { POST } from '@/app/api/auth/register/route'

const findUnique = prisma.user.findUnique as jest.Mock
const create = prisma.user.create as jest.Mock
const seal = sealIdentity as jest.Mock

const BODY = {
  firstName: 'Dana',
  lastName: 'Reed',
  email: 'dana@example.invalid',
  password: 'hunter2hunter2',
  acceptedTerms: true,
}

function post(body: unknown = BODY): Request {
  return new Request('http://localhost/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.9' },
    body: JSON.stringify(body),
  })
}

/** What Prisma throws when it cannot reach the database at all. */
function unreachable(): Error {
  const err = new Error('Can\'t reach database server at `localhost:5433`')
  err.name = 'PrismaClientInitializationError'
  return err
}

beforeEach(() => {
  // clearAllMocks resets call records but NOT implementations, so a
  // mockRejectedValue set by one test survives into the next one. Every mock
  // this suite steers is therefore given its happy-path behaviour back here,
  // explicitly: without the seal line below, the failure injected by the
  // "unexpected failure" block leaked forward and turned the 201 case red.
  jest.clearAllMocks()
  findUnique.mockResolvedValue(null)
  create.mockResolvedValue({ id: 'user-1', email: BODY.email })
  seal.mockResolvedValue(undefined)
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('register: an unreachable database', () => {
  it('answers 503 rather than an unhandled 500', async () => {
    findUnique.mockRejectedValue(unreachable())
    const res = await POST(post() as never)
    expect(res.status).toBe(503)
  })

  it('answers with a JSON sentence the page can show', async () => {
    findUnique.mockRejectedValue(unreachable())
    const res = await POST(post() as never)
    const body = await res.json()
    // The register page renders `data.error` directly, so this has to be a
    // sentence rather than a code, and has to say the attempt can be repeated.
    expect(typeof body.error).toBe('string')
    expect(body.error).toMatch(/again/i)
  })

  it('does not leak the database host to an unauthenticated caller', async () => {
    findUnique.mockRejectedValue(unreachable())
    const res = await POST(post() as never)
    const body = await res.json()
    expect(JSON.stringify(body)).not.toMatch(/localhost:5433|reach database/i)
  })

  it('is reported the same way when the failure comes later, at the write', async () => {
    // findUnique can succeed against a pool that dies before the insert.
    create.mockRejectedValue(unreachable())
    const res = await POST(post() as never)
    expect(res.status).toBe(503)
  })

  it('logs the real error for the operator', async () => {
    const err = unreachable()
    findUnique.mockRejectedValue(err)
    await POST(post() as never)
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('[register]'), err)
  })
})

describe('register: any other unexpected failure', () => {
  it('answers 500, not 503, because a bug is not worth retrying', async () => {
    seal.mockRejectedValue(new TypeError('cannot read properties of undefined'))
    const res = await POST(post() as never)
    expect(res.status).toBe(500)
  })

  it('still answers with JSON rather than an empty body', async () => {
    seal.mockRejectedValue(new TypeError('cannot read properties of undefined'))
    const res = await POST(post() as never)
    const body = await res.json()
    expect(typeof body.error).toBe('string')
    expect(body.error.length).toBeGreaterThan(0)
  })

  it('does not echo the underlying error', async () => {
    seal.mockRejectedValue(new TypeError('cannot read properties of undefined'))
    const res = await POST(post() as never)
    const body = await res.json()
    expect(JSON.stringify(body)).not.toMatch(/cannot read properties/i)
  })
})

describe('register: the answers that already worked keep working', () => {
  it('creates the account and asks for confirmation', async () => {
    const res = await POST(post() as never)
    expect(res.status).toBe(201)
    await expect(res.json()).resolves.toMatchObject({
      requiresVerification: true,
      email: BODY.email,
    })
  })

  it('refuses a duplicate address with 409', async () => {
    findUnique.mockResolvedValue({ id: 'existing', email: BODY.email })
    const res = await POST(post() as never)
    expect(res.status).toBe(409)
  })

  it('refuses a short password with 400', async () => {
    const res = await POST(post({ ...BODY, password: 'short' }) as never)
    expect(res.status).toBe(400)
  })
})

/**
 * The Terms box (2026-11-06). The form will not submit without it, but the
 * form is not the only thing that can POST here, so the route refuses too --
 * before any account work, and only for a literal `true`.
 */
describe('register: the Terms box is required', () => {
  it.each([
    ['missing', undefined],
    ['false', false],
    ['the string "true"', 'true'],
  ])('refuses when acceptedTerms is %s', async (_label, value) => {
    const res = await POST(post({ ...BODY, acceptedTerms: value }) as never)
    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toMatchObject({ error: expect.stringMatching(/Terms/) })
    expect(create).not.toHaveBeenCalled()
  })

  it('records the acceptance when the account is created', async () => {
    const { logAudit } = jest.requireMock('@/lib/audit') as { logAudit: jest.Mock }
    const res = await POST(post() as never)
    expect(res.status).toBe(201)
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ entity: 'TermsAcceptance', entityId: 'user-1' })
    )
  })
})

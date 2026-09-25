/**
 * @jest-environment node
 */

/**
 * Who the middleware lets as far as the review endpoints.
 *
 * Four modules in this feature gate on STAFF_ROLES -- listing the queue,
 * claiming, completing, revealing an identity -- and all four say STAFF, ADMIN,
 * SUPER_ADMIN. The middleware guarding /api/admin said ADMIN and SUPER_ADMIN,
 * full stop, so STAFF never reached any of them: the handlers' own STAFF branch
 * was unreachable code and a pastor's claim button would have answered 403.
 *
 * What is asserted here is the narrowness of the exception as much as the
 * exception itself. The floor drops for /api/admin/reviews and for nothing
 * else, it drops to STAFF and not below it, and the string boundary is a path
 * segment rather than a prefix -- /api/admin/reviewsomething is not the review
 * API and must not inherit its audience.
 */
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn() }))

import { NextRequest } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { middleware } from '@/middleware'

const asToken = getToken as unknown as jest.Mock

function signedInAs(role: string, extra: Record<string, unknown> = {}) {
  asToken.mockResolvedValue({
    role,
    email: `${role.toLowerCase()}@example.invalid`,
    // The dashboards sit behind a passkey second factor, and so does the admin
    // API. Every case below is about the role check, so the factor is satisfied
    // unless a test says otherwise.
    passkeyVerified: true,
    // Likewise the contact-address gate: these cases are about the role check,
    // so an address is on file unless a test says otherwise.
    hasContactAddress: true,
    ...extra,
  })
}

function get(path: string) {
  return middleware(new NextRequest(`http://localhost${path}`))
}

/** NextResponse.next() marks the request as passed through rather than answered. */
function passedThrough(res: Response): boolean {
  return res.headers.get('x-middleware-next') === '1'
}

beforeEach(() => {
  jest.clearAllMocks()
})

const CLAIM = '/api/admin/reviews/rev-1/claim'

describe('the review API', () => {
  it('lets a STAFF reviewer through, because every handler under it admits STAFF', async () => {
    signedInAs('STAFF')
    const res = await get(CLAIM)
    expect(res.status).toBe(200)
    expect(passedThrough(res)).toBe(true)
  })

  it('lets a supervisor through as well', async () => {
    signedInAs('ADMIN')
    expect(passedThrough(await get(CLAIM))).toBe(true)
  })

  it('still refuses a member', async () => {
    signedInAs('MEMBER')
    const res = await get(CLAIM)
    expect(res.status).toBe(403)
  })

  it('answers an anonymous caller with 401 rather than a login redirect', async () => {
    asToken.mockResolvedValue(null)
    const res = await get(CLAIM)
    expect(res.status).toBe(401)
  })

  // The wider audience is about the role, not about the second factor. A
  // password-only session reaches the queue's endpoints no sooner than it
  // reaches anything else.
  it('still requires the passkey step-up', async () => {
    signedInAs('STAFF', { passkeyVerified: false })
    const res = await get(CLAIM)
    expect(res.status).toBe(401)
    await expect(res.json()).resolves.toEqual({ error: 'Passkey verification required' })
  })
})

/**
 * The escalations endpoint, which the widening missed the first time.
 *
 * Its handler gates on the same STAFF_ROLES as the four above, so with the
 * floor left at ADMIN its STAFF branch was unreachable -- the exact dead branch
 * the exception was written to remove, one endpoint short. It failed closed, so
 * nothing leaked; what it cost is a pastor being unable to clear a case the
 * safety layer raised, and there is no other writer for that column anywhere in
 * the application.
 */
describe('the escalations API', () => {
  const ESCALATIONS = '/api/admin/escalations'

  it('lets a STAFF reviewer through, because its handler admits STAFF', async () => {
    signedInAs('STAFF')
    const res = await get(ESCALATIONS)
    expect(res.status).toBe(200)
    expect(passedThrough(res)).toBe(true)
  })

  it('still refuses a member', async () => {
    signedInAs('MEMBER')
    expect((await get(ESCALATIONS)).status).toBe(403)
  })

  // Segment boundary, not a string prefix, for this one too.
  it('does not extend the exception to a path that merely starts the same way', async () => {
    signedInAs('STAFF')
    expect((await get('/api/admin/escalations-export')).status).toBe(403)
  })
})

describe('the rest of the admin API', () => {
  it('is unchanged: STAFF is still refused', async () => {
    signedInAs('STAFF')
    expect((await get('/api/admin/users')).status).toBe(403)
  })

  // A bare string prefix would hand this path the review API's audience on the
  // strength of its first eighteen characters.
  it('does not extend the exception to a path that merely starts the same way', async () => {
    signedInAs('STAFF')
    expect((await get('/api/admin/reviewsomething')).status).toBe(403)
  })

  it('admits an admin to the rest of it, as before', async () => {
    signedInAs('ADMIN')
    expect(passedThrough(await get('/api/admin/users'))).toBe(true)
  })
})

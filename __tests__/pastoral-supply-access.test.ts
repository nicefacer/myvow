/**
 * @jest-environment node
 */

/**
 * The page's own role list and the router's must agree.
 *
 * The page this replaced listed STAFF, but /admin sits behind an ADMIN floor in
 * src/middleware.ts, so that branch could never run. The decision was to keep
 * the page in /admin and narrow it rather than widen the router: nothing on the
 * page is an action staff take, and the rest of the admin sidebar would be dead
 * links for them. This suite pins that agreement from the router's side, so a
 * future change to either list fails here instead of quietly diverging again.
 */
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn() }))

import { NextRequest } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { middleware } from '@/middleware'
import { PASTORAL_SUPPLY_ROLES } from '@/lib/pastoral-supply'

const asToken = getToken as unknown as jest.Mock

const PAGE = '/admin/on-demand-pastors'
const ALL_ROLES = ['GUEST', 'MEMBER', 'VOLUNTEER', 'COACH', 'STAFF', 'ADMIN', 'SUPER_ADMIN']

function signedInAs(role: string) {
  asToken.mockResolvedValue({
    role,
    email: `${role.toLowerCase()}@example.invalid`,
    passkeyVerified: true,
    // This suite is about the role gate on /admin/on-demand-pastors; an address
    // is on file so the contact-address gate does not intercept.
    hasContactAddress: true,
  })
}

function get(path: string) {
  return middleware(new NextRequest(`http://localhost${path}`))
}

function passedThrough(res: Response): boolean {
  return res.headers.get('x-middleware-next') === '1'
}

beforeEach(() => {
  jest.clearAllMocks()
  // Every refusal logs a warning by design; it is not what is under test.
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('the router and the page agree on who sees pastoral supply', () => {
  it.each(ALL_ROLES)('%s: middleware and page make the same decision', async (role) => {
    signedInAs(role)
    const res = await get(PAGE)
    expect(passedThrough(res)).toBe(PASTORAL_SUPPLY_ROLES.includes(role))
    if (!PASTORAL_SUPPLY_ROLES.includes(role)) {
      expect(res.headers.get('location')).toBe('http://localhost/unauthorized')
    }
  })

  it('sends an anonymous visitor to the admin login the page also names', async () => {
    asToken.mockResolvedValue(null)
    const res = await get(PAGE)
    const location = new URL(res.headers.get('location')!)
    expect(location.pathname).toBe('/auth/d/login')
    expect(location.searchParams.get('callbackUrl')).toBe(PAGE)
  })

  it('did not widen /admin for staff: a sibling path keeps the ADMIN floor too', async () => {
    signedInAs('STAFF')
    for (const path of [PAGE, `${PAGE}-export`, `${PAGE}/anything`, '/admin']) {
      const res = await get(path)
      expect(passedThrough(res)).toBe(false)
      expect(res.headers.get('location')).toBe('http://localhost/unauthorized')
    }
  })
})

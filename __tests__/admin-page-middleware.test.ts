/**
 * @jest-environment node
 */

/**
 * What the middleware does with the pages an administrator can hand to a
 * named person.
 *
 * /admin keeps its ADMIN floor for every page except the ones in the registry.
 * For those, the middleware stops refusing STAFF and VOLUNTEER outright and
 * lets them reach the server-side guard, which reads the database and is the
 * thing that actually decides. So what is asserted here is the shape of the
 * outer filter: it admits exactly the roles the page lists plus the two admin
 * roles, it admits them by membership and not by rank, and it does not widen
 * anything the registry does not name.
 */
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn() }))

// The real lookups, wrapped so one describe block can substitute a page that no
// real entry can be: every page in the registry is listed for STAFF, so there
// is no ambassadors-only page to point the "membership, not rank" tests at.
jest.mock('@/lib/admin-pages/registry', () => {
  const actual = jest.requireActual('@/lib/admin-pages/registry')
  return {
    ...actual,
    adminPageForPath: jest.fn(actual.adminPageForPath),
    adminPageForDataPath: jest.fn(actual.adminPageForDataPath),
  }
})

import { NextRequest } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { middleware } from '@/middleware'
import {
  ADMIN_PAGES,
  adminPageForPath,
  adminPageForDataPath,
  type AdminPage,
} from '@/lib/admin-pages/registry'

const asToken = getToken as unknown as jest.Mock
const pageForPath = adminPageForPath as unknown as jest.Mock
const pageForDataPath = adminPageForDataPath as unknown as jest.Mock

const realPageForPath = jest.requireActual('@/lib/admin-pages/registry')
  .adminPageForPath as (p: string) => AdminPage | undefined
const realPageForDataPath = jest.requireActual('@/lib/admin-pages/registry')
  .adminPageForDataPath as (p: string) => AdminPage | undefined

function signedInAs(role: string, extra: Record<string, unknown> = {}) {
  asToken.mockResolvedValue({
    role,
    email: `${role.toLowerCase()}@example.invalid`,
    // Every case below is about the role check, so the code second factor is
    // satisfied unless a test says otherwise.
    loginVerified: true,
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

function refusedToUnauthorized(res: Response): boolean {
  return (res.headers.get('location') ?? '').includes('/unauthorized')
}

beforeEach(() => {
  jest.clearAllMocks()
  // A test that swaps in a synthetic page must not leak it into the next one.
  pageForPath.mockImplementation(realPageForPath)
  pageForDataPath.mockImplementation(realPageForDataPath)
  // Refusals log a warning; keep the run output to the results.
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

const STAFF_PAGE = '/admin/chatrestore-cases'
const BOTH_PAGE = '/admin/events'

describe('a registry page', () => {
  it('lets STAFF through, so the grant guard behind it can decide', async () => {
    signedInAs('STAFF')
    expect(passedThrough(await get(STAFF_PAGE))).toBe(true)
  })

  it('lets VOLUNTEER through to a page their portal is listed on', async () => {
    signedInAs('VOLUNTEER')
    expect(passedThrough(await get(BOTH_PAGE))).toBe(true)
  })

  it('refuses VOLUNTEER on a page listed for staff only', async () => {
    signedInAs('VOLUNTEER')
    expect(refusedToUnauthorized(await get(STAFF_PAGE))).toBe(true)
  })

  it('still admits the admin roles, as before', async () => {
    signedInAs('ADMIN')
    expect(passedThrough(await get(STAFF_PAGE))).toBe(true)
    signedInAs('SUPER_ADMIN')
    expect(passedThrough(await get(BOTH_PAGE))).toBe(true)
  })

  it('opens a page nested under the registry href, not only the page itself', async () => {
    signedInAs('STAFF')
    expect(passedThrough(await get(`${BOTH_PAGE}/evt-1/edit`))).toBe(true)
  })

  it('refuses MEMBER on every registry page', async () => {
    signedInAs('MEMBER')
    for (const page of ADMIN_PAGES) {
      expect(refusedToUnauthorized(await get(page.href))).toBe(true)
    }
  })

  // COACH and VOLUNTEER both sit at level 3, so on a page listed for STAFF and
  // VOLUNTEER the lowest required level is 3 and a rank comparison would admit
  // every COACH. This is the real-world case of the synthetic fixture below:
  // no mock needed, the registry's own portals are enough to show it.
  it('refuses COACH on a page listed for STAFF and VOLUNTEER, although COACH ranks with VOLUNTEER', async () => {
    signedInAs('COACH')
    expect(refusedToUnauthorized(await get(BOTH_PAGE))).toBe(true)
  })

  // Not a role check, but the exception must not turn the second factor off for
  // the people it newly admits.
  it('still requires the code step-up for the roles it newly admits', async () => {
    signedInAs('STAFF', { loginVerified: false })
    const res = await get(STAFF_PAGE)
    expect(passedThrough(res)).toBe(false)
    expect(res.headers.get('location')).toContain('/auth/verify')
  })

  it('sends a signed-out visitor to the admin login, as before', async () => {
    asToken.mockResolvedValue(null)
    const res = await get(STAFF_PAGE)
    expect(res.headers.get('location')).toContain('/auth/d/login')
  })
})

/**
 * `wired: false` means no grant guard honours the page yet. Until one does, the
 * ADMIN floor is the only thing between such a page and a reader -- several of
 * them render their data on the server with no check of their own -- so
 * dropping the floor for one would remove the decision rather than defer it.
 */
describe('a registry page that is not wired to the grant guard yet', () => {
  const unwired = ADMIN_PAGES.filter((p) => !p.wired)

  it('has at least one such page to test against', () => {
    expect(unwired.length).toBeGreaterThan(0)
  })

  it('keeps the ADMIN floor: STAFF and VOLUNTEER are refused on every one', async () => {
    for (const role of ['STAFF', 'VOLUNTEER']) {
      signedInAs(role)
      for (const page of unwired) {
        expect(refusedToUnauthorized(await get(page.href))).toBe(true)
      }
    }
  })

  it('still admits an admin', async () => {
    signedInAs('ADMIN')
    expect(passedThrough(await get('/admin/content-approval'))).toBe(true)
  })
})

describe('the rest of /admin', () => {
  it('still refuses STAFF on a page the registry does not list', async () => {
    signedInAs('STAFF')
    expect(refusedToUnauthorized(await get('/admin/users'))).toBe(true)
  })

  it('still refuses VOLUNTEER on a page the registry does not list', async () => {
    signedInAs('VOLUNTEER')
    expect(refusedToUnauthorized(await get('/admin/users'))).toBe(true)
  })

  // The registry matches on a path segment. A bare string prefix would hand
  // /admin/eventsomething the audience of /admin/events.
  it('does not treat a lookalike path as a registry page', async () => {
    signedInAs('STAFF')
    expect(refusedToUnauthorized(await get('/admin/eventsomething'))).toBe(true)
  })

  it('still admits an admin, as before', async () => {
    signedInAs('ADMIN')
    expect(passedThrough(await get('/admin/users'))).toBe(true)
  })
})

/**
 * Membership, not rank.
 *
 * The role check admits anyone whose level is at or above the lowest required
 * level. STAFF sits at 4 and VOLUNTEER at 3, so a page listed for VOLUNTEER
 * alone would have admitted every STAFF through the numeric comparison even
 * though its portals do not name them. For registry paths the comparison is
 * bypassed and the page's own list is the whole answer.
 */
describe('a registry page listed for ambassadors only', () => {
  const VOLUNTEER_ONLY: AdminPage = {
    key: 'ambassadors-only-fixture',
    href: '/admin/ambassadors-only-fixture',
    label: 'Fixture',
    description: 'Not a real page.',
    icon: 'Circle',
    dataPaths: ['/api/admin/ambassadors-only-fixture'],
    portals: ['VOLUNTEER'],
    wired: true,
    grantEnforced: true,
  }

  beforeEach(() => {
    pageForPath.mockImplementation((p: string) =>
      p === VOLUNTEER_ONLY.href ? VOLUNTEER_ONLY : realPageForPath(p)
    )
    pageForDataPath.mockImplementation((p: string) =>
      p === VOLUNTEER_ONLY.dataPaths[0] ? VOLUNTEER_ONLY : realPageForDataPath(p)
    )
  })

  it('refuses STAFF on the page, although STAFF outranks VOLUNTEER', async () => {
    signedInAs('STAFF')
    expect(refusedToUnauthorized(await get(VOLUNTEER_ONLY.href))).toBe(true)
  })

  it('refuses STAFF on its data path with a 403, for the same reason', async () => {
    signedInAs('STAFF')
    expect((await get(VOLUNTEER_ONLY.dataPaths[0])).status).toBe(403)
  })

  it('admits VOLUNTEER, the role it is listed for', async () => {
    signedInAs('VOLUNTEER')
    expect(passedThrough(await get(VOLUNTEER_ONLY.href))).toBe(true)
    expect(passedThrough(await get(VOLUNTEER_ONLY.dataPaths[0]))).toBe(true)
  })

  it('admits the admin roles regardless', async () => {
    signedInAs('ADMIN')
    expect(passedThrough(await get(VOLUNTEER_ONLY.href))).toBe(true)
  })
})

describe('a registry data path under /api/admin', () => {
  it('answers 403 JSON, not a redirect, for a refused role', async () => {
    signedInAs('MEMBER')
    const res = await get('/api/admin/reviews')
    expect(res.status).toBe(403)
    expect(res.headers.get('location')).toBeNull()
    await expect(res.json()).resolves.toEqual({ error: 'Forbidden' })
  })

  it('lets STAFF through', async () => {
    signedInAs('STAFF')
    expect(passedThrough(await get('/api/admin/escalations'))).toBe(true)
  })

  // The data paths of a staff-only page are not an ambassador's to call.
  it('refuses VOLUNTEER on the data path of a staff-only page', async () => {
    signedInAs('VOLUNTEER')
    expect((await get('/api/admin/reviews/rev-1/claim')).status).toBe(403)
  })
})

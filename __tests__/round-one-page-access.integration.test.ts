/**
 * @jest-environment node
 */

/**
 * The four admin pages that used to be dead links for staff, against a real
 * Postgres: that the person who was granted one gets in, that nobody else does,
 * and that giving the page away did not widen the endpoint behind it.
 *
 * The endpoint half carries the weight. /api/reports and /api/payroll are
 * shared handlers that gate themselves inline, outside /api/admin, so
 * middleware never sees them and the handler is the only lock. A grant branch
 * written as "anyone who holds the page" would turn a plain signed-in member
 * away from nothing; each refusal below is therefore asked of a member and of a
 * staff member with no grant, not only of an anonymous caller.
 *
 * Nothing is torn down, for the reason admin-page-grants.integration gives:
 * grant event rows are append-only and hold Restrict keys on both users.
 */

const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

process.env.DATABASE_URL = testDatabaseUrl()

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))

// Stand-ins for the two framework edges the page layouts use. redirect() throws
// in Next, which is what stops a server component rendering, so this one does.
const mockRequireUser = jest.fn()
jest.mock('@/lib/session', () => ({
  requireUser: (...args: unknown[]) => mockRequireUser(...args),
}))
jest.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`)
  },
}))

const { NextRequest } = require('next/server')
const { prisma } = require('@/lib/prisma')
const { setGrantedPages } = require('@/lib/admin-pages/grants')
const { adminPageByKey } = require('@/lib/admin-pages/registry')
const beneficiaries = require('@/app/api/beneficiaries/route')
const events = require('@/app/api/events/route')
const reports = require('@/app/api/reports/route')
const payroll = require('@/app/api/payroll/route')
const BeneficiariesLayout = require('@/app/admin/beneficiaries/layout').default
const EventsLayout = require('@/app/admin/events/layout').default
const ReportsLayout = require('@/app/admin/reports/layout').default

const RUN = Date.now()

type TestRole = 'SUPER_ADMIN' | 'ADMIN' | 'STAFF' | 'COACH' | 'VOLUNTEER' | 'MEMBER'

let sequence = 0
let admin: { id: string }

async function createUser(label: string, role: TestRole, status = 'ACTIVE') {
  sequence += 1
  return prisma.user.create({
    data: {
      email: `round-one-${label}-${RUN}-${sequence}@test.invalid`,
      firstName: 'Fixture',
      lastName: label,
      role,
      status,
    },
    select: { id: true },
  })
}

function signedInAs(user: { id: string }, role: string) {
  currentSession = { user: { id: user.id, role } }
  mockRequireUser.mockResolvedValue({ id: user.id, role })
}

async function grant(user: { id: string }, ...pageKeys: string[]) {
  await setGrantedPages({ userId: user.id, pageKeys, actorId: admin.id })
}

const url = (path: string) => `http://localhost${path}`
const getReq = (path: string) => new NextRequest(url(path))
const postReq = (path: string, body: unknown) =>
  new NextRequest(url(path), { method: 'POST', body: JSON.stringify(body) })

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, refusing to write`)
  }
  admin = await createUser('admin', 'ADMIN')
})

beforeEach(() => {
  currentSession = null
  mockRequireUser.mockReset()
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('/api/beneficiaries', () => {
  // Today the handler asks only that a session exists, so any signed-in member
  // reads every beneficiary's record. This is the case that must go red first.
  it('refuses a signed-in member', async () => {
    const member = await createUser('ben-member', 'MEMBER')
    signedInAs(member, 'MEMBER')
    expect((await beneficiaries.GET(getReq('/api/beneficiaries'))).status).toBe(403)
  })

  it('refuses a staff member with no grant', async () => {
    const staff = await createUser('ben-staff', 'STAFF')
    signedInAs(staff, 'STAFF')
    expect((await beneficiaries.GET(getReq('/api/beneficiaries'))).status).toBe(403)
  })

  it('refuses a caller who is not signed in', async () => {
    expect((await beneficiaries.GET(getReq('/api/beneficiaries'))).status).toBe(401)
  })

  it('lets a granted staff member read beneficiaries', async () => {
    const staff = await createUser('ben-granted-staff', 'STAFF')
    await grant(staff, 'beneficiaries')
    signedInAs(staff, 'STAFF')
    const res = await beneficiaries.GET(getReq('/api/beneficiaries'))
    expect(res.status).toBe(200)
    expect(Array.isArray((await res.json()).beneficiaries)).toBe(true)
  })

  // Beneficiaries is offered to staff only: it shows names, contact details and
  // needs assessments in plaintext with no reveal log, and no dead link this work
  // repairs was an ambassador's. A grant row for one (setGrantedPages does not
  // check portals) must open nothing.
  it('refuses a volunteer holding a beneficiaries grant row', async () => {
    const volunteer = await createUser('ben-granted-volunteer', 'VOLUNTEER')
    await grant(volunteer, 'beneficiaries')
    signedInAs(volunteer, 'VOLUNTEER')
    expect((await beneficiaries.GET(getReq('/api/beneficiaries'))).status).toBe(403)
  })

  it('does not let a grant on another page read beneficiaries', async () => {
    const staff = await createUser('ben-other-grant', 'STAFF')
    await grant(staff, 'events')
    signedInAs(staff, 'STAFF')
    expect((await beneficiaries.GET(getReq('/api/beneficiaries'))).status).toBe(403)
  })

  it('stops serving the moment the grant is revoked', async () => {
    const staff = await createUser('ben-revoked', 'STAFF')
    await grant(staff, 'beneficiaries')
    signedInAs(staff, 'STAFF')
    expect((await beneficiaries.GET(getReq('/api/beneficiaries'))).status).toBe(200)

    await grant(staff)
    expect((await beneficiaries.GET(getReq('/api/beneficiaries'))).status).toBe(403)
  })

  it('stops serving a granted account that has been suspended', async () => {
    const staff = await createUser('ben-suspended', 'STAFF')
    await grant(staff, 'beneficiaries')
    await prisma.user.update({ where: { id: staff.id }, data: { status: 'SUSPENDED' } })
    signedInAs(staff, 'STAFF')
    expect((await beneficiaries.GET(getReq('/api/beneficiaries'))).status).toBe(403)
  })

  // The write was as open as the read: any member could create a beneficiary.
  it('refuses a member who tries to create a beneficiary, and writes nothing', async () => {
    const member = await createUser('ben-post-member', 'MEMBER')
    signedInAs(member, 'MEMBER')
    const marker = `Refused${RUN}`
    const res = await beneficiaries.POST(
      postReq('/api/beneficiaries', { firstName: marker, lastName: 'Fixture' })
    )
    expect(res.status).toBe(403)
    expect(await prisma.beneficiary.count({ where: { firstName: marker } })).toBe(0)
  })

  it('lets a granted staff member create one', async () => {
    const staff = await createUser('ben-post-staff', 'STAFF')
    await grant(staff, 'beneficiaries')
    signedInAs(staff, 'STAFF')
    const marker = `Created${RUN}`
    const res = await beneficiaries.POST(
      postReq('/api/beneficiaries', { firstName: marker, lastName: 'Fixture' })
    )
    expect(res.status).toBe(201)
    expect(await prisma.beneficiary.count({ where: { firstName: marker } })).toBe(1)
  })
})

describe('/api/events', () => {
  // The listing is public and always was: it serves published events to the
  // events page every visitor sees, so a grant has nothing to open here.
  it('serves the listing to a granted staff member', async () => {
    const staff = await createUser('events-staff', 'STAFF')
    await grant(staff, 'events')
    signedInAs(staff, 'STAFF')
    expect((await events.GET(getReq('/api/events'))).status).toBe(200)
  })
})

describe('/api/reports', () => {
  it('refuses a signed-in member', async () => {
    const member = await createUser('rep-member', 'MEMBER')
    signedInAs(member, 'MEMBER')
    expect((await reports.GET(getReq('/api/reports?type=overview'))).status).toBe(403)
  })

  it('refuses a staff member with no grant', async () => {
    const staff = await createUser('rep-staff', 'STAFF')
    signedInAs(staff, 'STAFF')
    expect((await reports.GET(getReq('/api/reports?type=overview'))).status).toBe(403)
  })

  it('refuses a caller who is not signed in', async () => {
    expect((await reports.GET(getReq('/api/reports?type=overview'))).status).toBe(401)
  })

  it('lets a granted staff member read the overview', async () => {
    const staff = await createUser('rep-granted', 'STAFF')
    await grant(staff, 'reports')
    signedInAs(staff, 'STAFF')
    const res = await reports.GET(getReq('/api/reports?type=overview'))
    expect(res.status).toBe(200)
    expect((await res.json()).overview).toBeDefined()
  })

  // The registry offers this page as programme reporting, and the spec keeps
  // revenue off the assignable list. The overview is the platform's revenue
  // summary beside two head counts, so a grantee gets the counts and an
  // administrator gets everything. Asserted by key, both ways: an allow-list
  // for the grantee and the full set for the admin, so a field added to the
  // handler later has to be placed in one audience on purpose.
  it('gives a granted staff member the head counts and no revenue', async () => {
    const staff = await createUser('rep-granted-shape', 'STAFF')
    await grant(staff, 'reports')
    signedInAs(staff, 'STAFF')
    const body = await (await reports.GET(getReq('/api/reports?type=overview'))).json()

    expect(Object.keys(body).sort()).toEqual(['overview'])
    expect(Object.keys(body.overview).sort()).toEqual(['users', 'volunteers'])
    expect(typeof body.overview.users).toBe('number')
    expect(typeof body.overview.volunteers).toBe('number')
  })

  it('gives an administrator the full overview, revenue included', async () => {
    signedInAs(admin, 'ADMIN')
    const body = await (await reports.GET(getReq('/api/reports?type=overview'))).json()

    expect(Object.keys(body).sort()).toEqual(['monthlyRevenue', 'overview', 'recentPayments'])
    expect(Object.keys(body.overview).sort()).toEqual(['orders', 'subscriptions', 'users', 'volunteers'])
    expect(Array.isArray(body.recentPayments)).toBe(true)
    expect(Array.isArray(body.monthlyRevenue)).toBe(true)
  })

  // The page asks for the overview only. The subscriber listing is cross-user
  // customer data the endpoint offers beside it, and the grant was not for that.
  it.each(['subscribers', 'programs'])('keeps the %s report to administrators', async (type) => {
    const staff = await createUser(`rep-granted-${type}`, 'STAFF')
    await grant(staff, 'reports')
    signedInAs(staff, 'STAFF')
    expect((await reports.GET(getReq(`/api/reports?type=${type}`))).status).toBe(403)

    signedInAs(admin, 'ADMIN')
    expect((await reports.GET(getReq(`/api/reports?type=${type}`))).status).toBe(200)
  })

  it('does not let a grant on another page read reports', async () => {
    const staff = await createUser('rep-other-grant', 'STAFF')
    await grant(staff, 'beneficiaries')
    signedInAs(staff, 'STAFF')
    expect((await reports.GET(getReq('/api/reports?type=overview'))).status).toBe(403)
  })

  // Reports is offered to staff only. A grant row for a volunteer can exist
  // (setGrantedPages does not check portals); the handler must not honour it.
  it('refuses a volunteer holding a reports grant row', async () => {
    const volunteer = await createUser('rep-volunteer', 'VOLUNTEER')
    await grant(volunteer, 'reports')
    signedInAs(volunteer, 'VOLUNTEER')
    expect((await reports.GET(getReq('/api/reports?type=overview'))).status).toBe(403)
  })
})

describe('/api/payroll', () => {
  // GET returns every employee's record: staffId is an optional filter, never a
  // scope, so the page is the team's pay and not "My Payroll". It is not
  // assignable until a version scoped to the viewer exists, which is why these
  // refuse even a staff member who has been handed a row for it.
  it('refuses a signed-in member', async () => {
    const member = await createUser('pay-member', 'MEMBER')
    signedInAs(member, 'MEMBER')
    expect((await payroll.GET(getReq('/api/payroll'))).status).toBe(403)
  })

  it('refuses a staff member with no grant', async () => {
    const staff = await createUser('pay-staff', 'STAFF')
    signedInAs(staff, 'STAFF')
    expect((await payroll.GET(getReq('/api/payroll'))).status).toBe(403)
  })

  it('refuses a staff member even holding a payroll grant row', async () => {
    const staff = await createUser('pay-granted', 'STAFF')
    await grant(staff, 'payroll')
    signedInAs(staff, 'STAFF')
    expect((await payroll.GET(getReq('/api/payroll'))).status).toBe(403)
  })

  it('is not an assignable page', () => {
    expect(adminPageByKey('payroll')?.wired).toBe(false)
  })
})

describe('an admin', () => {
  beforeEach(() => signedInAs(admin, 'ADMIN'))

  it('is still served on all four', async () => {
    expect((await beneficiaries.GET(getReq('/api/beneficiaries'))).status).toBe(200)
    expect((await events.GET(getReq('/api/events'))).status).toBe(200)
    expect((await reports.GET(getReq('/api/reports?type=overview'))).status).toBe(200)
    expect((await payroll.GET(getReq('/api/payroll'))).status).toBe(200)
  })
})

// The page half. Each layout is the server-side guard for a client page that
// cannot call it itself; a reader without a grant must be sent away rather than
// handed the page's shell.
describe.each([
  ['beneficiaries', BeneficiariesLayout],
  ['events', EventsLayout],
  ['reports', ReportsLayout],
] as const)('the %s page', (key, Layout) => {
  const open = async () => Layout({ children: null })

  it('sends a staff member with no grant to /unauthorized', async () => {
    const staff = await createUser(`page-${key}-none`, 'STAFF')
    signedInAs(staff, 'STAFF')
    await expect(open()).rejects.toThrow('NEXT_REDIRECT /unauthorized')
  })

  it('opens for a staff member granted it', async () => {
    const staff = await createUser(`page-${key}-granted`, 'STAFF')
    await grant(staff, key)
    signedInAs(staff, 'STAFF')
    await expect(open()).resolves.toBeDefined()
  })

  it('does not open for a grant on a different page', async () => {
    const staff = await createUser(`page-${key}-other`, 'STAFF')
    await grant(staff, key === 'events' ? 'beneficiaries' : 'events')
    signedInAs(staff, 'STAFF')
    await expect(open()).rejects.toThrow('NEXT_REDIRECT /unauthorized')
  })

  it('opens for an admin', async () => {
    signedInAs(admin, 'ADMIN')
    await expect(open()).resolves.toBeDefined()
  })
})

export {}

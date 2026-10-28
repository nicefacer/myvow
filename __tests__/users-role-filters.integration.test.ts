/**
 * @jest-environment node
 */

/**
 * The admin user list's ambassador and coach filters, against a real Postgres.
 *
 * `isAmbassador` and `isCoach` used to be written straight into the Prisma
 * `where`, but neither is a column on User. Prisma rejected the query, and
 * /admin/volunteers swallowed the rejection with its own `.catch`, so the page
 * rendered an empty list and nothing ever reported it. A mock of Prisma would
 * have accepted any `where` at all, so these run the real query.
 *
 * Each assertion pins to the fixture it cares about by searching on that
 * fixture's exact email (the one lookup the route still supports). The test
 * database is shared and accumulates volunteers from other suites, so "the
 * first page contains my row" would be a race; "the search for my row, filtered
 * by role, does or does not return it" is not.
 *
 * Nothing is torn down: the rows are uniquely named and the suite never reads
 * anything it did not create.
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

const { NextRequest } = require('next/server')
const { prisma } = require('@/lib/prisma')
const { GET } = require('@/app/api/users/route')

const RUN = Date.now()

type Fixture = { id: string; email: string }
let admin: Fixture
let volunteer: Fixture
let coach: Fixture
let staff: Fixture

async function createUser(label: string, role: string, isStaff = false): Promise<Fixture> {
  const email = `users-role-filters-${label}-${RUN}@test.invalid`
  const user = await prisma.user.create({
    data: { email, firstName: 'Fixture', lastName: label, role, isStaff },
    select: { id: true },
  })
  return { id: user.id, email }
}

async function list(query: string) {
  const res = await GET(new NextRequest(`http://localhost/api/users?${query}`))
  const body = await res.json()
  return { status: res.status, ids: (body.users ?? []).map((u: { id: string }) => u.id) as string[], body }
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, refusing to write`)
  }
  admin = await createUser('admin', 'ADMIN')
  volunteer = await createUser('volunteer', 'VOLUNTEER')
  coach = await createUser('coach', 'COACH')
  staff = await createUser('staff', 'STAFF', true)
})

beforeEach(() => {
  currentSession = { user: { id: admin.id, role: 'ADMIN' } }
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('GET /api/users role filters', () => {
  it('returns ambassadors when asked for them', async () => {
    const found = await list(`isAmbassador=true&search=${encodeURIComponent(volunteer.email)}`)
    expect(found.status).toBe(200)
    expect(found.ids).toEqual([volunteer.id])

    const other = await list(`isAmbassador=true&search=${encodeURIComponent(staff.email)}`)
    expect(other.status).toBe(200)
    expect(other.ids).not.toContain(staff.id)
  })

  it('returns only ambassadors from the unsearched list', async () => {
    const res = await GET(new NextRequest('http://localhost/api/users?isAmbassador=true&limit=50'))
    expect(res.status).toBe(200)
    const { users } = await res.json()
    expect(users.length).toBeGreaterThan(0)
    expect(users.every((u: { role: string }) => u.role === 'VOLUNTEER')).toBe(true)
  })

  it('returns coaches when asked for them', async () => {
    const found = await list(`isCoach=true&search=${encodeURIComponent(coach.email)}`)
    expect(found.status).toBe(200)
    expect(found.ids).toEqual([coach.id])

    const other = await list(`isCoach=true&search=${encodeURIComponent(volunteer.email)}`)
    expect(other.status).toBe(200)
    expect(other.ids).toEqual([])
  })

  it('still returns staff by the isStaff flag', async () => {
    const found = await list(`isStaff=true&search=${encodeURIComponent(staff.email)}`)
    expect(found.status).toBe(200)
    expect(found.ids).toEqual([staff.id])

    const other = await list(`isStaff=true&search=${encodeURIComponent(volunteer.email)}`)
    expect(other.ids).toEqual([])
  })

  it('lets an explicit role win over an ambassador flag instead of overwriting it', async () => {
    // role=STAFF&isAmbassador=true contradicts itself. The caller named the
    // role explicitly, so that is what they get; the flag must not silently
    // replace it and return results for a filter they did not ask for.
    const staffRow = await list(`role=STAFF&isAmbassador=true&search=${encodeURIComponent(staff.email)}`)
    expect(staffRow.status).toBe(200)
    expect(staffRow.ids).toEqual([staff.id])

    const volunteerRow = await list(`role=STAFF&isAmbassador=true&search=${encodeURIComponent(volunteer.email)}`)
    expect(volunteerRow.ids).toEqual([])
  })

  it('lets an explicit role win over a coach flag instead of overwriting it', async () => {
    const staffRow = await list(`role=STAFF&isCoach=true&search=${encodeURIComponent(staff.email)}`)
    expect(staffRow.ids).toEqual([staff.id])

    const coachRow = await list(`role=STAFF&isCoach=true&search=${encodeURIComponent(coach.email)}`)
    expect(coachRow.ids).toEqual([])
  })

  it('matches nobody when both flags are given, rather than letting one overwrite the other', async () => {
    // A user has one role, so "coach and ambassador" is empty. Either flag
    // silently winning would return the volunteer or the coach instead.
    for (const email of [volunteer.email, coach.email]) {
      const found = await list(`isCoach=true&isAmbassador=true&search=${encodeURIComponent(email)}`)
      expect(found.status).toBe(200)
      expect(found.ids).toEqual([])
    }
  })

  it('does not list a soft-deleted account, nor count it in the total', async () => {
    const gone = await createUser('deleted-volunteer', 'VOLUNTEER')
    await prisma.user.update({ where: { id: gone.id }, data: { deletedAt: new Date() } })

    // Pinned by exact email, so this cannot pass merely because the row fell
    // off a page. Every caller of this endpoint already tried to drop deleted
    // accounts client-side and silently failed, because `deletedAt` was not in
    // the select -- the exclusion belongs in the `where`, where `count` sees it.
    const searched = await list(`isAmbassador=true&search=${encodeURIComponent(gone.email)}`)
    expect(searched.status).toBe(200)
    expect(searched.ids).toEqual([])
    expect(searched.body.total).toBe(0)

    // And a live ambassador is still returned, so the exclusion is not simply
    // refusing everything.
    const live = await list(`isAmbassador=true&search=${encodeURIComponent(volunteer.email)}`)
    expect(live.ids).toEqual([volunteer.id])
  })

  it('does not return names', async () => {
    const found = await list(`isAmbassador=true&search=${encodeURIComponent(volunteer.email)}`)
    expect(Object.keys(found.body.users[0]).sort()).toEqual(
      ['avatar', 'createdAt', 'emailVerified', 'id', 'isStaff', 'role'],
    )
  })

  it('refuses a non-admin before it looks at any filter', async () => {
    currentSession = { user: { id: staff.id, role: 'STAFF' } }
    const res = await GET(new NextRequest('http://localhost/api/users?isAmbassador=true'))
    expect(res.status).toBe(403)
  })
})

export {}

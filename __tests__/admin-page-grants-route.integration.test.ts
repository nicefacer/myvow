/**
 * @jest-environment node
 */

/**
 * The route that hands out admin pages, against a real Postgres.
 *
 * Every refusal here is checked twice: that the response says no, and that no
 * grant row was written. A route that answered 400 after saving would pass the
 * first check alone, and "refused" would then mean "told off, but given it".
 * That is why the database is read back after each one rather than the status
 * code being trusted.
 *
 * Nothing is torn down, for the reason admin-page-grants.integration gives:
 * the event rows are append-only and hold Restrict keys on both users. Every
 * test makes its own target so none depends on another's rows.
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
const { GET, PUT } = require('@/app/api/admin/page-grants/route')
const { grantedPageKeys } = require('@/lib/admin-pages/grants')
const { ADMIN_PAGES } = require('@/lib/admin-pages/registry')

const RUN = Date.now()

let sequence = 0
let admin: { id: string }

async function createUser(
  label: string,
  role: string,
  extra: { isStaff?: boolean; status?: string } = {}
): Promise<{ id: string }> {
  sequence += 1
  return prisma.user.create({
    data: {
      email: `admin-page-grants-route-${label}-${RUN}-${sequence}@test.invalid`,
      firstName: 'Fixture',
      lastName: label,
      role,
      ...extra,
    },
    select: { id: true },
  })
}

function signedInAs(user: { id: string }, role: string) {
  currentSession = { user: { id: user.id, role } }
}

function put(body: unknown) {
  return PUT(
    new NextRequest('http://localhost/api/admin/page-grants', {
      method: 'PUT',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  )
}

function get(userId?: string) {
  const query = userId === undefined ? '' : `?userId=${encodeURIComponent(userId)}`
  return GET(new NextRequest(`http://localhost/api/admin/page-grants${query}`))
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, refusing to write`)
  }
  admin = await createUser('admin', 'ADMIN')
})

beforeEach(() => {
  signedInAs(admin, 'ADMIN')
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('who may use the route', () => {
  it('refuses a caller who is not signed in', async () => {
    currentSession = null
    const target = await createUser('anon-target', 'STAFF')
    expect((await get(target.id)).status).toBe(401)
    expect((await put({ userId: target.id, pageKeys: ['payroll'] })).status).toBe(401)
    expect(await grantedPageKeys(target.id)).toEqual([])
  })

  it('refuses a caller who is not an admin', async () => {
    const staff = await createUser('staff-caller', 'STAFF')
    const target = await createUser('staff-target', 'STAFF')
    signedInAs(staff, 'STAFF')

    const res = await put({ userId: target.id, pageKeys: ['chatrestore-cases'] })
    expect(res.status).toBe(401)
    expect(typeof (await res.json()).error).toBe('string')
    expect((await get(target.id)).status).toBe(401)
    expect(await grantedPageKeys(target.id)).toEqual([])
  })

  it('goes by the role in the database, not the one the token still carries', async () => {
    // A demoted administrator's token says ADMIN until they sign in again.
    const demoted = await createUser('demoted', 'STAFF')
    const target = await createUser('demoted-target', 'STAFF')
    signedInAs(demoted, 'ADMIN')

    expect((await put({ userId: target.id, pageKeys: ['chatrestore-cases'] })).status).toBe(401)
    expect(await grantedPageKeys(target.id)).toEqual([])
  })

  it('refuses an administrator whose account is no longer active', async () => {
    const suspended = await createUser('suspended-admin', 'ADMIN', { status: 'SUSPENDED' })
    const target = await createUser('suspended-admin-target', 'STAFF')
    signedInAs(suspended, 'ADMIN')

    expect((await put({ userId: target.id, pageKeys: ['chatrestore-cases'] })).status).toBe(401)
    expect(await grantedPageKeys(target.id)).toEqual([])
  })

  it('lets a super admin through', async () => {
    const superAdmin = await createUser('super', 'SUPER_ADMIN')
    const target = await createUser('super-target', 'STAFF')
    signedInAs(superAdmin, 'SUPER_ADMIN')

    expect((await put({ userId: target.id, pageKeys: ['events'] })).status).toBe(200)
  })
})

describe('PUT /api/admin/page-grants', () => {
  it('grants a page to a staff member and records who did it', async () => {
    const target = await createUser('grant-staff', 'STAFF')

    const res = await put({ userId: target.id, pageKeys: ['chatrestore-cases'] })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ granted: ['chatrestore-cases'], revoked: [] })

    const rows = await prisma.adminPageGrant.findMany({ where: { userId: target.id } })
    expect(rows.map((r: { pageKey: string; grantedById: string }) => [r.pageKey, r.grantedById])).toEqual([
      ['chatrestore-cases', admin.id],
    ])
  })

  it('takes the actor from the session, not from the body', async () => {
    const target = await createUser('actor-target', 'STAFF')
    const someoneElse = await createUser('someone-else', 'ADMIN')

    await put({ userId: target.id, pageKeys: ['events'], actorId: someoneElse.id })

    const rows = await prisma.adminPageGrant.findMany({ where: { userId: target.id } })
    expect(rows[0].grantedById).toBe(admin.id)
  })

  it('is a replacement: what is not listed is revoked, and saving again changes nothing', async () => {
    const target = await createUser('replace', 'STAFF')
    await put({ userId: target.id, pageKeys: ['events', 'reports'] })

    const swapped = await put({ userId: target.id, pageKeys: ['events', 'chatrestore-cases'] })
    expect(await swapped.json()).toEqual({ granted: ['chatrestore-cases'], revoked: ['reports'] })
    expect(await grantedPageKeys(target.id)).toEqual(['chatrestore-cases', 'events'])

    const again = await put({ userId: target.id, pageKeys: ['events', 'chatrestore-cases'] })
    expect(again.status).toBe(200)
    expect(await again.json()).toEqual({ granted: [], revoked: [] })
  })

  it('revokes everything for an empty list', async () => {
    const target = await createUser('revoke-all', 'STAFF')
    await put({ userId: target.id, pageKeys: ['events', 'reports'] })

    const res = await put({ userId: target.id, pageKeys: [] })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ granted: [], revoked: ['events', 'reports'] })
    expect(await grantedPageKeys(target.id)).toEqual([])
  })

  it('grants a page both portals share to an ambassador', async () => {
    const target = await createUser('grant-ambassador', 'VOLUNTEER')

    const res = await put({ userId: target.id, pageKeys: ['events'] })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ granted: ['events'], revoked: [] })
  })

  it('refuses a page that is not in the registry, and grants none of the set', async () => {
    const target = await createUser('unknown-key', 'STAFF')

    const res = await put({ userId: target.id, pageKeys: ['events', 'users'] })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/not assignable/i)
    expect(await grantedPageKeys(target.id)).toEqual([])
  })

  it('refuses a staff-only page for an ambassador, and says which', async () => {
    const target = await createUser('cross-portal', 'VOLUNTEER')

    const res = await put({ userId: target.id, pageKeys: ['events', 'reports'] })
    expect(res.status).toBe(400)
    const { error } = await res.json()
    expect(error).toContain('Programme Reports')
    expect(error).not.toContain('All Events')
    // The page both portals share is not granted on the side.
    expect(await grantedPageKeys(target.id)).toEqual([])
  })

  it('refuses every staff-only page for an ambassador, decided from the registry', async () => {
    const target = await createUser('cross-portal-all', 'VOLUNTEER')
    const staffOnly = ADMIN_PAGES.filter((p: { portals: string[] }) => !p.portals.includes('VOLUNTEER'))
    expect(staffOnly.length).toBeGreaterThan(0)

    for (const page of staffOnly) {
      const res = await put({ userId: target.id, pageKeys: [page.key] })
      expect([page.key, res.status]).toEqual([page.key, 400])
    }
    expect(await grantedPageKeys(target.id)).toEqual([])
  })

  it('refuses a page whose guard does not honour grants yet, naming it', async () => {
    // A grant on an unwired page opens nothing today, then goes live the day
    // that page is wired, with nobody having decided it. The panel never offers
    // these; this is the API-level path.
    const target = await createUser('unwired', 'STAFF')
    const unwired = ADMIN_PAGES.filter((p: { wired: boolean }) => !p.wired)
    expect(unwired.length).toBeGreaterThan(0)

    for (const page of unwired.filter((p: { portals: string[] }) => p.portals.includes('STAFF'))) {
      const res = await put({ userId: target.id, pageKeys: ['events', page.key] })
      expect([page.key, res.status]).toEqual([page.key, 400])
      expect((await res.json()).error).toContain(page.label)
    }
    // The wired page in the same set is not granted on the side.
    expect(await grantedPageKeys(target.id)).toEqual([])
  })

  it('refuses an unwired page that both portals share, for an ambassador', async () => {
    // The staff-only loop above never reaches the ambassador side of the check.
    const target = await createUser('unwired-ambassador', 'VOLUNTEER')

    const res = await put({ userId: target.id, pageKeys: ['content-approval'] })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain('Content Approval')
    expect(await grantedPageKeys(target.id)).toEqual([])
  })

  it('treats a duplicate key in one body as one grant, and refuses it as one', async () => {
    const staffTarget = await createUser('duplicate-staff', 'STAFF')
    const ok = await put({ userId: staffTarget.id, pageKeys: ['events', 'events'] })
    expect(await ok.json()).toEqual({ granted: ['events'], revoked: [] })

    const ambassador = await createUser('duplicate-ambassador', 'VOLUNTEER')
    const refused = await put({ userId: ambassador.id, pageKeys: ['reports', 'reports'] })
    expect(refused.status).toBe(400)
    expect(await grantedPageKeys(ambassador.id)).toEqual([])
  })

  it.each(['Events', 'EVENTS', ' events', 'events ', 'events/'])(
    'does not take %j for the page it resembles',
    async (key) => {
      const target = await createUser('near-miss', 'STAFF')

      const res = await put({ userId: target.id, pageKeys: [key] })
      expect(res.status).toBe(400)
      expect((await res.json()).error).toMatch(/not assignable/i)
      expect(await grantedPageKeys(target.id)).toEqual([])
    }
  )

  it('answers 409 and creates nothing when the held set changes under it', async () => {
    // An ambassador carrying a stale reports grant: held, so not an add, so the
    // cross-portal refusal never looks at it. Another admin then revokes it
    // between this route's read and the write, which would turn the retained
    // key into a brand new reports grant for an ambassador that no refusal saw.
    const target = await createUser('race', 'VOLUNTEER')
    await prisma.adminPageGrant.create({
      data: { userId: target.id, pageKey: 'reports', grantedById: admin.id },
    })

    const delegate = prisma.adminPageGrant
    const realFindMany = delegate.findMany.bind(delegate)
    const spy = jest.spyOn(delegate, 'findMany').mockImplementationOnce(async (args: unknown) => {
      const rows = await realFindMany(args)
      await delegate.deleteMany({ where: { userId: target.id } })
      return rows
    })
    try {
      const res = await put({ userId: target.id, pageKeys: ['reports', 'events'] })
      expect(res.status).toBe(409)
      expect((await res.json()).error).toMatch(/changed/i)
    } finally {
      spy.mockRestore()
    }
    expect(await grantedPageKeys(target.id)).toEqual([])
  })

  it('still lets an admin revoke a grant that sits on an unwired page', async () => {
    const target = await createUser('revoke-unwired', 'STAFF')
    await prisma.adminPageGrant.create({
      data: { userId: target.id, pageKey: 'volunteers', grantedById: admin.id },
    })
    await put({ userId: target.id, pageKeys: ['volunteers', 'events'] })
    expect(await grantedPageKeys(target.id)).toEqual(['events', 'volunteers'])

    const res = await put({ userId: target.id, pageKeys: ['events'] })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ granted: [], revoked: ['volunteers'] })
    expect(await grantedPageKeys(target.id)).toEqual(['events'])
  })

  it('refuses a MEMBER who merely has isStaff set, naming the role', async () => {
    const target = await createUser('member-staff-flag', 'MEMBER', { isStaff: true })

    const res = await put({ userId: target.id, pageKeys: ['events'] })
    expect(res.status).toBe(400)
    const { error } = await res.json()
    expect(error).toMatch(/role/i)
    expect(error).toContain('MEMBER')
    expect(await grantedPageKeys(target.id)).toEqual([])
  })

  it('refuses a coach, who has no admin portal either', async () => {
    const target = await createUser('coach', 'COACH')
    expect((await put({ userId: target.id, pageKeys: ['events'] })).status).toBe(400)
    expect(await grantedPageKeys(target.id)).toEqual([])
  })

  it('refuses to grant a page to an administrator, who already holds them all', async () => {
    const other = await createUser('other-admin', 'ADMIN')

    const res = await put({ userId: other.id, pageKeys: ['events'] })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/administrator/i)
    expect(await grantedPageKeys(other.id)).toEqual([])
  })

  it.each(['SUSPENDED', 'BANNED', 'DELETED'])(
    'refuses a new grant to a %s account, naming the status',
    async (status) => {
      const target = await createUser(`status-${status}`, 'STAFF', { status })

      const res = await put({ userId: target.id, pageKeys: ['events'] })
      expect(res.status).toBe(400)
      expect((await res.json()).error).toContain(status)
      expect(await grantedPageKeys(target.id)).toEqual([])
    }
  )

  it('still lets an admin take grants away from an account that is no longer active', async () => {
    // The refusal is about handing access out. Refusing the revocation too
    // would leave a suspended person's grants impossible to clean up.
    const target = await createUser('revoke-suspended', 'STAFF')
    await put({ userId: target.id, pageKeys: ['events', 'reports'] })
    await prisma.user.update({ where: { id: target.id }, data: { status: 'SUSPENDED' } })

    const res = await put({ userId: target.id, pageKeys: ['events'] })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ granted: [], revoked: ['reports'] })
    expect(await grantedPageKeys(target.id)).toEqual(['events'])
  })

  it('still lets an admin clear grants that a role change left on the wrong portal', async () => {
    const target = await createUser('revoke-demoted', 'STAFF')
    await put({ userId: target.id, pageKeys: ['reports', 'events'] })
    await prisma.user.update({ where: { id: target.id }, data: { role: 'VOLUNTEER' } })

    const res = await put({ userId: target.id, pageKeys: ['events'] })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ granted: [], revoked: ['reports'] })
  })

  it('answers 404 for a person who does not exist', async () => {
    const res = await put({ userId: 'no-such-user', pageKeys: ['events'] })
    expect(res.status).toBe(404)
    expect(typeof (await res.json()).error).toBe('string')
  })

  it.each([
    ['pageKeys is not an array', { userId: 'x', pageKeys: 'events' }],
    ['pageKeys holds a non-string', { userId: 'x', pageKeys: [1] }],
    ['pageKeys is missing', { userId: 'x' }],
    ['userId is missing', { pageKeys: [] }],
    ['userId is empty', { userId: '', pageKeys: [] }],
    ['the body is an array', []],
    ['the body is not JSON', 'not json'],
  ])('refuses a malformed body: %s', async (_name, body) => {
    const res = await put(body)
    expect(res.status).toBe(400)
    expect(typeof (await res.json()).error).toBe('string')
  })
})

describe('GET /api/admin/page-grants', () => {
  it('lists the pages a staff member may hold, with what the panel needs to label them', async () => {
    const target = await createUser('get-staff', 'STAFF')
    await put({ userId: target.id, pageKeys: ['events', 'chatrestore-cases'] })

    const res = await get(target.id)
    expect(res.status).toBe(200)
    const { pages, granted } = await res.json()

    expect(granted).toEqual(['chatrestore-cases', 'events'])
    const keys = pages.map((p: { key: string }) => p.key)
    expect(keys).toEqual(expect.arrayContaining(['reports', 'events', 'beneficiaries']))
    expect(Object.keys(pages[0]).sort()).toEqual(['description', 'key', 'label'])
  })

  it('offers only wired pages, because a grant on any other opens nothing', async () => {
    const target = await createUser('get-wired', 'STAFF')

    const { pages } = await (await get(target.id)).json()
    const keys = pages.map((p: { key: string }) => p.key)
    const unwired = ADMIN_PAGES.filter((p: { wired: boolean }) => !p.wired).map((p: { key: string }) => p.key)
    expect(unwired.length).toBeGreaterThan(0)
    for (const key of unwired) expect(keys).not.toContain(key)
  })

  // wired is what lets middleware admit the portal; it says nothing about the
  // page asking for the grant. The case queue is wired and still admits every
  // STAFF member by role, so a checkbox for it would write a grant that opens
  // nothing -- and unticking it would toast "Pages updated" while removing no
  // access at all, which an admin would take as having closed a clinical queue.
  it('does not offer a page that is wired but whose guard does not enforce a grant', async () => {
    const target = await createUser('get-unenforced', 'STAFF')
    const unenforced = ADMIN_PAGES.filter(
      (p: { wired: boolean; grantEnforced: boolean }) => p.wired && !p.grantEnforced
    ).map((p: { key: string }) => p.key)
    expect(unenforced).toContain('chatrestore-cases')

    const { pages } = await (await get(target.id)).json()
    const keys = pages.map((p: { key: string }) => p.key)
    for (const key of unenforced) expect(keys).not.toContain(key)
  })

  it('offers an ambassador only the pages their portal may hold', async () => {
    const target = await createUser('get-ambassador', 'VOLUNTEER')

    const { pages } = await (await get(target.id)).json()
    const keys = pages.map((p: { key: string }) => p.key)
    expect(keys).toContain('events')
    for (const staffOnly of ['chatrestore-cases', 'reports', 'beneficiaries']) {
      expect(keys).not.toContain(staffOnly)
    }
  })

  it('offers nothing to a role that cannot reach /admin', async () => {
    const target = await createUser('get-member', 'MEMBER', { isStaff: true })

    const res = await get(target.id)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ pages: [], granted: [] })
  })

  it.each([
    ['an administrator', 'ADMIN', 'ACTIVE'],
    ['a super admin', 'SUPER_ADMIN', 'ACTIVE'],
    ['a suspended staff member', 'STAFF', 'SUSPENDED'],
    ['a banned ambassador', 'VOLUNTEER', 'BANNED'],
    ['a deleted staff member', 'STAFF', 'DELETED'],
  ])('offers nothing for %s, since every tick would be refused', async (_name, role, status) => {
    const target = await createUser(`get-${status}-${role}`, role, { status })

    const res = await get(target.id)
    expect(res.status).toBe(200)
    expect((await res.json()).pages).toEqual([])
  })

  it('answers 400 without a userId and 404 for a person who does not exist', async () => {
    expect((await get()).status).toBe(400)
    expect((await get('no-such-user')).status).toBe(404)
  })
})

export {}

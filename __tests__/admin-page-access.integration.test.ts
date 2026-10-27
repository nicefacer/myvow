/**
 * @jest-environment node
 */

/**
 * Whether a person may open an admin page, against a real Postgres.
 *
 * The cases that matter are the ones a mock would pass by construction: that a
 * revocation bites on the very next call, that a grant on one page does not
 * open another, and that an account which is no longer active loses its pages
 * even though its grant rows are still there. Each reads the database; none
 * stubs the grant lookup.
 *
 * Nothing is torn down, for the reason admin-page-grants.integration gives:
 * grant event rows cannot be deleted and hold Restrict keys on both users.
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

// Stand-ins for the two framework edges only. redirect() throws in Next, which
// is what stops a server component rendering, so the stand-in throws too.
const mockRequireUser = jest.fn()
jest.mock('@/lib/session', () => ({
  requireUser: (...args: unknown[]) => mockRequireUser(...args),
}))
const mockRedirect = jest.fn((to: string) => {
  throw new Error(`NEXT_REDIRECT ${to}`)
})
jest.mock('next/navigation', () => ({ redirect: (to: string) => mockRedirect(to) }))

const { prisma } = require('@/lib/prisma')
const { setGrantedPages } = require('@/lib/admin-pages/grants')
const {
  canOpenAdminPage,
  requireAdminPage,
  adminPageActorFrom,
} = require('@/lib/admin-pages/access')

const RUN = Date.now()

type TestRole = 'SUPER_ADMIN' | 'ADMIN' | 'STAFF' | 'COACH' | 'VOLUNTEER' | 'MEMBER'

let sequence = 0
let admin: { id: string }
let staff: { id: string }
let member: { id: string }

async function createUser(
  label: string,
  role: TestRole,
  status = 'ACTIVE'
): Promise<{ id: string }> {
  sequence += 1
  return prisma.user.create({
    data: {
      email: `admin-page-access-${label}-${RUN}-${sequence}@test.invalid`,
      firstName: 'Fixture',
      lastName: label,
      role,
      status,
    },
    select: { id: true },
  })
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, refusing to write`)
  }
  admin = await createUser('admin', 'ADMIN')
})

beforeEach(async () => {
  mockRequireUser.mockReset()
  mockRedirect.mockClear()
  staff = await createUser('staff', 'STAFF')
  member = await createUser('member', 'MEMBER')
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('canOpenAdminPage', () => {
  it('lets an admin open a page nobody granted them', async () => {
    expect(await canOpenAdminPage({ id: admin.id, role: 'ADMIN' }, 'chatrestore-cases')).toBe(true)
  })

  it('lets a super admin open a page nobody granted them', async () => {
    const superAdmin = await createUser('super', 'SUPER_ADMIN')
    expect(
      await canOpenAdminPage({ id: superAdmin.id, role: 'SUPER_ADMIN' }, 'chatrestore-cases')
    ).toBe(true)
  })

  it('refuses a staff member with no grant', async () => {
    expect(await canOpenAdminPage({ id: staff.id, role: 'STAFF' }, 'chatrestore-cases')).toBe(false)
  })

  it('lets a granted staff member in', async () => {
    await setGrantedPages({ userId: staff.id, pageKeys: ['reports'], actorId: admin.id })
    expect(await canOpenAdminPage({ id: staff.id, role: 'STAFF' }, 'reports')).toBe(true)
  })

  // The case queue's own guard still admits every STAFF member by role, so a
  // grant row on it is neither required nor sufficient to be told yes by this
  // function: answering true would claim an enforcement the page does not make.
  it('does not treat a grant on a page whose guard ignores grants as access', async () => {
    await setGrantedPages({ userId: staff.id, pageKeys: ['chatrestore-cases'], actorId: admin.id })
    expect(await canOpenAdminPage({ id: staff.id, role: 'STAFF' }, 'chatrestore-cases')).toBe(false)
  })

  it('lets a granted volunteer in', async () => {
    const volunteer = await createUser('volunteer', 'VOLUNTEER')
    await setGrantedPages({ userId: volunteer.id, pageKeys: ['events'], actorId: admin.id })
    expect(await canOpenAdminPage({ id: volunteer.id, role: 'VOLUNTEER' }, 'events')).toBe(true)
  })

  // The same user object is asked twice, so the only thing that can change the
  // answer is the database. A cached answer would still say true here.
  it('refuses again as soon as the grant is revoked', async () => {
    await setGrantedPages({ userId: staff.id, pageKeys: ['reports'], actorId: admin.id })
    const person = { id: staff.id, role: 'STAFF' }
    expect(await canOpenAdminPage(person, 'reports')).toBe(true)

    await setGrantedPages({ userId: staff.id, pageKeys: [], actorId: admin.id })
    expect(await canOpenAdminPage(person, 'reports')).toBe(false)
  })

  it('does not let a grant on one page open another', async () => {
    await setGrantedPages({ userId: staff.id, pageKeys: ['events'], actorId: admin.id })
    expect(await canOpenAdminPage({ id: staff.id, role: 'STAFF' }, 'reports')).toBe(false)
  })

  it('refuses a MEMBER even with a grant row', async () => {
    await setGrantedPages({ userId: member.id, pageKeys: ['events'], actorId: admin.id })
    expect(await canOpenAdminPage({ id: member.id, role: 'MEMBER' }, 'events')).toBe(false)
  })

  // The portals rule: a grant row can exist for a volunteer on a staff-only page
  // (setGrantedPages does not stop it). Reports, beneficiaries and payroll are
  // staff-only pages; the case queue is too, but it is not grant-enforced yet and
  // so refuses everyone below ADMIN here for that reason instead.
  it.each(['reports', 'beneficiaries', 'payroll'])(
    'refuses a volunteer holding a grant on the staff-only page %s',
    async (pageKey) => {
      const volunteer = await createUser('volunteer-staff-only', 'VOLUNTEER')
      await setGrantedPages({ userId: volunteer.id, pageKeys: [pageKey], actorId: admin.id })
      expect(await canOpenAdminPage({ id: volunteer.id, role: 'VOLUNTEER' }, pageKey)).toBe(false)
    }
  )

  it.each(['events'])(
    'lets a volunteer in to the both-portals page %s when granted',
    async (pageKey) => {
      const volunteer = await createUser('volunteer-both', 'VOLUNTEER')
      await setGrantedPages({ userId: volunteer.id, pageKeys: [pageKey], actorId: admin.id })
      expect(await canOpenAdminPage({ id: volunteer.id, role: 'VOLUNTEER' }, pageKey)).toBe(true)
    }
  )

  it('refuses a COACH even with a grant row', async () => {
    const coach = await createUser('coach', 'COACH')
    await setGrantedPages({ userId: coach.id, pageKeys: ['events'], actorId: admin.id })
    expect(await canOpenAdminPage({ id: coach.id, role: 'COACH' }, 'events')).toBe(false)
  })

  // The session says ADMIN; the account was demoted since. Only the stored role
  // counts, so the shortcut is gone and the missing grant now matters.
  it('gives no admin shortcut to a session claiming ADMIN for a stored STAFF', async () => {
    expect(await canOpenAdminPage({ id: staff.id, role: 'ADMIN' }, 'events')).toBe(false)
  })

  it('still honours a grant when the session role is stale', async () => {
    await setGrantedPages({ userId: staff.id, pageKeys: ['events'], actorId: admin.id })
    expect(await canOpenAdminPage({ id: staff.id, role: 'MEMBER' }, 'events')).toBe(true)
  })

  // A registered page whose guard is not switched on has nothing behind it, so a
  // grant row on one (setGrantedPages writes it; payroll was wired once and is
  // not now) must open nothing. Middleware refuses these too, but it is the outer
  // filter and this is the check that decides.
  it.each(['payroll', 'media'])(
    'refuses a staff member holding a grant row on the unwired page %s',
    async (pageKey) => {
      await setGrantedPages({ userId: staff.id, pageKeys: [pageKey], actorId: admin.id })
      expect(await canOpenAdminPage({ id: staff.id, role: 'STAFF' }, pageKey)).toBe(false)
    }
  )

  it('still lets an admin open a page that is not wired', async () => {
    expect(await canOpenAdminPage({ id: admin.id, role: 'ADMIN' }, 'payroll')).toBe(true)
  })

  it('refuses a page the registry does not know to anyone below ADMIN', async () => {
    expect(await canOpenAdminPage({ id: staff.id, role: 'STAFF' }, 'no-such-page')).toBe(false)
  })

  it('refuses someone who has no account at all', async () => {
    expect(
      await canOpenAdminPage({ id: 'no-such-user', role: 'ADMIN' }, 'chatrestore-cases')
    ).toBe(false)
  })

  // A suspended, banned or deleted account keeps its grant rows -- setGrantedPages
  // does not refuse such a target and nothing sweeps them -- so the grant alone
  // cannot be what admits someone.
  describe.each(['SUSPENDED', 'BANNED', 'DELETED'])('an account that is %s', (status) => {
    it('loses a page it was granted, though the grant row remains', async () => {
      await setGrantedPages({ userId: staff.id, pageKeys: ['events'], actorId: admin.id })
      expect(await canOpenAdminPage({ id: staff.id, role: 'STAFF' }, 'events')).toBe(true)

      await prisma.user.update({ where: { id: staff.id }, data: { status } })

      expect(await prisma.adminPageGrant.count({ where: { userId: staff.id } })).toBe(1)
      expect(await canOpenAdminPage({ id: staff.id, role: 'STAFF' }, 'events')).toBe(false)
    })

    it('loses the admin shortcut too', async () => {
      const inactive = await createUser(`admin-${status.toLowerCase()}`, 'ADMIN', status)
      expect(await canOpenAdminPage({ id: inactive.id, role: 'ADMIN' }, 'events')).toBe(false)
    })
  })

  it('refuses a super admin whose account is not active', async () => {
    const banned = await createUser('super-banned', 'SUPER_ADMIN', 'BANNED')
    expect(await canOpenAdminPage({ id: banned.id, role: 'SUPER_ADMIN' }, 'events')).toBe(false)
  })
})

describe('requireAdminPage', () => {
  function signedInAs(user: { id: string; role: string }) {
    const signedIn = {
      ...user,
      avatar: null,
      email: 'someone@test.invalid',
      firstName: 'Fixture',
      lastName: 'Person',
    }
    mockRequireUser.mockResolvedValue(signedIn)
    return signedIn
  }

  it('returns the signed-in user when they hold the page', async () => {
    await setGrantedPages({ userId: staff.id, pageKeys: ['events'], actorId: admin.id })
    const signedIn = signedInAs({ id: staff.id, role: 'STAFF' })

    expect(await requireAdminPage('events')).toBe(signedIn)
    expect(mockRequireUser).toHaveBeenCalledWith('/auth/s/login')
    expect(mockRedirect).not.toHaveBeenCalled()
  })

  it('sends someone without the page to /unauthorized', async () => {
    signedInAs({ id: staff.id, role: 'STAFF' })

    await expect(requireAdminPage('events')).rejects.toThrow('NEXT_REDIRECT /unauthorized')
  })
})

describe('adminPageActorFrom', () => {
  it('returns the id of a granted staff member', async () => {
    await setGrantedPages({ userId: staff.id, pageKeys: ['events'], actorId: admin.id })
    const session = { user: { id: staff.id, role: 'STAFF' } }
    expect(await adminPageActorFrom(session, 'events')).toBe(staff.id)
  })

  it('returns the id of an admin', async () => {
    const session = { user: { id: admin.id, role: 'ADMIN' } }
    expect(await adminPageActorFrom(session, 'events')).toBe(admin.id)
  })

  it('returns null for staff without the page', async () => {
    const session = { user: { id: staff.id, role: 'STAFF' } }
    expect(await adminPageActorFrom(session, 'events')).toBeNull()
  })

  it('returns null for a stale ADMIN session on a demoted account', async () => {
    const session = { user: { id: staff.id, role: 'ADMIN' } }
    expect(await adminPageActorFrom(session, 'events')).toBeNull()
  })

  it('returns null, not an error, when there is no usable session', async () => {
    expect(await adminPageActorFrom(null, 'events')).toBeNull()
    expect(await adminPageActorFrom({}, 'events')).toBeNull()
    expect(await adminPageActorFrom({ user: { role: 'ADMIN' } }, 'events')).toBeNull()
  })

  it('decides on the stored role when the session carries none', async () => {
    expect(await adminPageActorFrom({ user: { id: admin.id } }, 'events')).toBe(admin.id)
  })

  it('returns null once the grant is revoked', async () => {
    await setGrantedPages({ userId: staff.id, pageKeys: ['events'], actorId: admin.id })
    const session = { user: { id: staff.id, role: 'STAFF' } }
    expect(await adminPageActorFrom(session, 'events')).toBe(staff.id)

    await setGrantedPages({ userId: staff.id, pageKeys: [], actorId: admin.id })
    expect(await adminPageActorFrom(session, 'events')).toBeNull()
  })

  it('returns null for a suspended account that still holds the grant', async () => {
    await setGrantedPages({ userId: staff.id, pageKeys: ['events'], actorId: admin.id })
    await prisma.user.update({ where: { id: staff.id }, data: { status: 'SUSPENDED' } })

    const session = { user: { id: staff.id, role: 'STAFF' } }
    expect(await adminPageActorFrom(session, 'events')).toBeNull()
  })
})

export {}

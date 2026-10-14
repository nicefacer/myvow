/**
 * @jest-environment node
 */

/**
 * ensureProfileForUser: the unblock. Before this, coachProfile.create existed
 * nowhere in src/, so no coach could ever have a storefront.
 * Run `npm run test:db:reset` first.
 */
export {}

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const { ensureProfileForUser } = require('@/lib/coach-storefront/profile') as typeof import('@/lib/coach-storefront/profile')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0
async function makeUser(): Promise<string> {
  n += 1
  const user = await prisma.user.create({
    data: { email: `sfprof-${n}-${run}@example.test`, firstName: 'C', lastName: `U${n}`, role: 'COACH' },
    select: { id: true },
  })
  return user.id
}

// Handles are unique platform-wide and the test DB persists between runs, so
// clear the stems the assertions below pin exactly; otherwise a re-run without
// `npm run test:db:reset` would get "-2" suffixes.
beforeAll(async () => {
  // Guard first: never run a destructive statement unless the connection really
  // landed on the test database.
  const rows = await prisma.$queryRawUnsafe<{ current_database: string }[]>('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)

  await prisma.coachProfile.deleteMany({
    where: { OR: [{ handle: { startsWith: 'dr-sarah-jenkins' } }, { handle: { startsWith: 'mary-okonkwo' } }] },
  })
})

afterAll(async () => {
  await prisma.$disconnect()
})

describe('ensureProfileForUser', () => {
  it('creates an unpublished profile with a slugified handle', async () => {
    const userId = await makeUser()
    const result = await ensureProfileForUser(userId, 'Dr. Sarah Jenkins')

    expect(result.created).toBe(true)
    expect(result.handle).toBe('dr-sarah-jenkins')

    const row = await prisma.coachProfile.findUnique({
      where: { id: result.id },
      select: { isPublished: true, displayName: true, userId: true },
    })
    // A storefront nobody has filled in must not be live on the marketplace.
    expect(row?.isPublished).toBe(false)
    expect(row?.displayName).toBe('Dr. Sarah Jenkins')
    expect(row?.userId).toBe(userId)
  })

  it('REGRESSION: is idempotent -- a second approval returns the same profile', async () => {
    // userId is @unique on CoachProfile, so a naive create throws on the
    // second call and a re-approval would 500.
    const userId = await makeUser()
    const first = await ensureProfileForUser(userId, 'Grace Adeyemi')
    const second = await ensureProfileForUser(userId, 'Grace Adeyemi')

    expect(second.id).toBe(first.id)
    expect(second.created).toBe(false)
    expect(await prisma.coachProfile.count({ where: { userId } })).toBe(1)
  })

  it('REGRESSION: two coaches whose names slugify identically both get a profile', async () => {
    // handle is @unique platform-wide, so this collision is across profiles.
    const a = await ensureProfileForUser(await makeUser(), 'Mary Okonkwo')
    const b = await ensureProfileForUser(await makeUser(), 'mary  okonkwo')

    expect(a.handle).toBe('mary-okonkwo')
    expect(b.handle).toBe('mary-okonkwo-2')
  })

  it('falls back to a usable handle when the name slugifies to nothing', async () => {
    const result = await ensureProfileForUser(await makeUser(), '!!!')
    expect(result.handle).toMatch(/^coach(-\d+)?$/)
  })

  it('REGRESSION: an email-shaped hint never becomes the public display name', async () => {
    // Callers fall back to the account email for a coach with no name. Publishing
    // the storefront unedited would otherwise disclose that address.
    const result = await ensureProfileForUser(await makeUser(), 'coach-nameless@example.test')
    const row = await prisma.coachProfile.findUnique({
      where: { id: result.id },
      select: { displayName: true },
    })
    expect(row?.displayName).toBe('MyVow coach')
    expect(row?.displayName).not.toContain('@')
  })

  it('derives the handle from the local part of an email-shaped hint', async () => {
    const result = await ensureProfileForUser(await makeUser(), 'coach-nameless@example.test')
    expect(result.handle.startsWith('coach-nameless')).toBe(true)
    expect(result.handle).not.toContain('@')
    expect(result.handle).not.toContain('example')
  })
})

/* eslint-disable @typescript-eslint/no-require-imports */
const { backfillCoachProfiles } = require('../scripts/backfill-coach-profiles') as typeof import('../scripts/backfill-coach-profiles')
/* eslint-enable @typescript-eslint/no-require-imports */

describe('backfillCoachProfiles', () => {
  it('gives an existing COACH without a profile a draft one', async () => {
    const userId = await makeUser() // role: 'COACH', no profile
    const result = await backfillCoachProfiles()

    expect(result.created).toBeGreaterThanOrEqual(1)
    const row = await prisma.coachProfile.findUnique({
      where: { userId },
      select: { isPublished: true },
    })
    expect(row?.isPublished).toBe(false)
  })

  it('REGRESSION: is idempotent -- a second run creates nothing', async () => {
    await makeUser()
    await backfillCoachProfiles()
    const second = await backfillCoachProfiles()
    expect(second.created).toBe(0)
  })

  it('leaves non-coaches alone', async () => {
    const member = await prisma.user.create({
      data: { email: `sfmember-${run}@example.test`, firstName: 'M', lastName: 'M', role: 'MEMBER' },
      select: { id: true },
    })
    await backfillCoachProfiles()
    expect(await prisma.coachProfile.count({ where: { userId: member.id } })).toBe(0)
  })
})

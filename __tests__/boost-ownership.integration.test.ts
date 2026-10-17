/**
 * @jest-environment node
 */

/**
 * You may only boost your own content.
 *
 * api/boost/payment charges the caller's wallet and sets boostedUntil. It used
 * to look the entity up by id alone, so any signed-in member with a balance
 * could boost content that was not theirs. Two of the four payable types have
 * no member owner at all:
 *
 *   events.submittedByUserId NULL  an NGO-created event
 *   Program                        an NGO programme: budget, beneficiaries
 *
 * so a member could put the organisation's own programme on HOMEPAGE_FEATURED
 * by posting its id. These pin canBoost, which the route now calls before the
 * price lookup and well before the wallet is touched.
 *
 * Someone else's row answers the same as a missing one, so the endpoint cannot
 * be used to confirm that an id exists.
 *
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
const { canBoost, boostOwnerId, isPlatformRole } = require('@/lib/boost/ownership') as typeof import('@/lib/boost/ownership')
const { listMyBoostable } = require('@/lib/boost/mine') as typeof import('@/lib/boost/mine')
/* eslint-enable @typescript-eslint/no-require-imports */

type Role = 'MEMBER' | 'COACH' | 'STAFF' | 'ADMIN' | 'SUPER_ADMIN'

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let n = 0

async function makeUser(role: Role = 'MEMBER'): Promise<string> {
  n += 1
  return (
    await prisma.user.create({
      data: { email: `boostown-${n}-${run}@example.test`, firstName: 'U', lastName: `N${n}`, role },
      select: { id: true },
    })
  ).id
}

async function makeEvent(submittedByUserId: string | null): Promise<string> {
  n += 1
  return (
    await prisma.event.create({
      data: {
        title: `Boost Event ${n} ${run}`,
        slug: `boost-event-${n}-${run}`,
        description: 'd',
        eventType: 'WORKSHOP',
        category: 'c',
        startDate: new Date(),
        endDate: new Date(Date.now() + 3_600_000),
        gallery: '[]',
        targetAudience: undefined,
        submittedByUserId,
      } as never,
      select: { id: true },
    })
  ).id
}

async function makePost(authorId: string): Promise<string> {
  n += 1
  return (
    await prisma.blogPost.create({
      data: {
        title: `Boost Post ${n} ${run}`,
        slug: `boost-post-${n}-${run}`,
        content: 'c',
        excerpt: 'e',
        categories: '[]',
        tags: '[]',
        authorId,
      } as never,
      select: { id: true },
    })
  ).id
}

describe('boostOwnerId', () => {
  it('is undefined for a row that does not exist, which is not the same as unowned', async () => {
    await expect(boostOwnerId('EVENT', `missing-${run}`)).resolves.toBeUndefined()
    await expect(boostOwnerId('BLOG_POST', `missing-${run}`)).resolves.toBeUndefined()
  })

  it('reads the owner of each type that has one', async () => {
    const owner = await makeUser()
    await expect(boostOwnerId('EVENT', await makeEvent(owner))).resolves.toBe(owner)
    await expect(boostOwnerId('BLOG_POST', await makePost(owner))).resolves.toBe(owner)
  })

  it('is null, not undefined, for an NGO-created event', async () => {
    // submittedByUserId NULL means staff created it, not that it is missing.
    await expect(boostOwnerId('EVENT', await makeEvent(null))).resolves.toBeNull()
  })
})

describe('canBoost', () => {
  it('allows the owner', async () => {
    const owner = await makeUser()
    const eventId = await makeEvent(owner)
    await expect(canBoost({ userId: owner, role: 'MEMBER' }, 'EVENT', eventId)).resolves.toBe('allowed')
  })

  it('refuses a stranger, and says not-found rather than not-yours', async () => {
    // The endpoint answers 404 for both, so it is not an oracle for ids.
    const owner = await makeUser()
    const stranger = await makeUser()
    const eventId = await makeEvent(owner)
    await expect(canBoost({ userId: stranger, role: 'MEMBER' }, 'EVENT', eventId)).resolves.toBe('not-found')
  })

  it('refuses a member on an NGO-created event -- the original hole', async () => {
    const member = await makeUser()
    const ngoEvent = await makeEvent(null)
    await expect(canBoost({ userId: member, role: 'MEMBER' }, 'EVENT', ngoEvent)).resolves.toBe('not-found')
  })

  it('refuses a member on any Program at all', async () => {
    // A Program has no owner column, so no member can ever own one. Before the
    // check, posting a programme id boosted the organisation's own programme.
    const member = await makeUser()
    const program = await prisma.program.findFirst({ select: { id: true } })
    if (!program) {
      // No seeded programmes in this database; the type rule still holds.
      await expect(canBoost({ userId: member, role: 'MEMBER' }, 'PROGRAM', `missing-${run}`)).resolves.toBe('not-found')
      return
    }
    await expect(canBoost({ userId: member, role: 'MEMBER' }, 'PROGRAM', program.id)).resolves.toBe('not-found')
  })

  it('refuses a coach as firmly as a plain member', async () => {
    const owner = await makeUser()
    const coach = await makeUser('COACH')
    const postId = await makePost(owner)
    await expect(canBoost({ userId: coach, role: 'COACH' }, 'BLOG_POST', postId)).resolves.toBe('not-found')
  })

  it.each(['STAFF', 'ADMIN', 'SUPER_ADMIN'] as const)('lets %s boost content it does not own', async (role) => {
    // How MyVow's own content and programmes get boosted at all.
    const owner = await makeUser()
    const staff = await makeUser(role)
    const ngoEvent = await makeEvent(null)
    const ownedPost = await makePost(owner)
    expect(isPlatformRole(role)).toBe(true)
    await expect(canBoost({ userId: staff, role }, 'EVENT', ngoEvent)).resolves.toBe('allowed')
    await expect(canBoost({ userId: staff, role }, 'BLOG_POST', ownedPost)).resolves.toBe('allowed')
  })

  it('still refuses a platform role on a row that does not exist', async () => {
    const admin = await makeUser('ADMIN')
    await expect(canBoost({ userId: admin, role: 'ADMIN' }, 'EVENT', `missing-${run}`)).resolves.toBe('not-found')
  })
})

describe('listMyBoostable', () => {
  it('returns only rows belonging to the caller, never another member or the NGO', async () => {
    const mine = await makeUser()
    const theirs = await makeUser()
    const myEvent = await makeEvent(mine)
    const theirEvent = await makeEvent(theirs)
    const ngoEvent = await makeEvent(null)

    const rows = await listMyBoostable(mine)
    const ids = rows.map((r) => r.entityId)
    expect(ids).toContain(myEvent)
    expect(ids).not.toContain(theirEvent)
    expect(ids).not.toContain(ngoEvent)
  })

  it('offers no programmes, whatever is in the table', async () => {
    const member = await makeUser()
    const rows = await listMyBoostable(member)
    expect(rows.map((r) => r.entityType)).not.toContain('PROGRAM')
  })
})

afterAll(async () => {
  await prisma.$disconnect()
})

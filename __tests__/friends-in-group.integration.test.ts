/**
 * @jest-environment node
 */
export {} // force module scope, matching the other *.integration.test.ts files

const TEST_DB = 'myvow_test'
function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}
process.env.DATABASE_URL = testDatabaseUrl()
delete process.env.TOGETHER_API_KEY

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { friendsInGroup } = require('@/lib/groups/social')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function uniq() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}
async function makeUser() {
  return prisma.user.create({
    data: { email: `fig-${uniq()}@test.invalid`, firstName: 'Fig', lastName: 'Test' },
    select: { id: true },
  })
}
async function makeGroup(ownerId: string) {
  const s = uniq()
  return prisma.group.create({
    data: {
      name: `FIG ${s}`,
      createdByUserId: ownerId,
      inviteCode: `fig-${s}`,
      memberships: { create: { userId: ownerId, role: 'OWNER' } },
    },
  })
}
const join = (groupId: string, userId: string) => prisma.groupMembership.create({ data: { groupId, userId } })
const follow = (a: string, b: string) => prisma.follow.create({ data: { followerId: a, followingId: b } })

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })

describe('friendsInGroup', () => {
  it('counts mutual-follow members, not one-way follows or non-members', async () => {
    const viewer = await makeUser()
    const mutual = await makeUser()
    const oneWay = await makeUser()
    const followsMe = await makeUser()
    const outsider = await makeUser()
    const group = await makeGroup(viewer.id)
    for (const u of [mutual, oneWay, followsMe]) await join(group.id, u.id)

    await follow(viewer.id, mutual.id)
    await follow(mutual.id, viewer.id)
    await follow(viewer.id, oneWay.id) // one-way only
    await follow(followsMe.id, viewer.id) // one-way the other way
    await follow(viewer.id, outsider.id) // mutual but not a member
    await follow(outsider.id, viewer.id)

    expect(await friendsInGroup(group.id, viewer.id)).toBe(1)
  })

  it('excludes a blocked member in either direction', async () => {
    const viewer = await makeUser()
    const a = await makeUser()
    const b = await makeUser()
    const c = await makeUser()
    const group = await makeGroup(viewer.id)
    for (const u of [a, b, c]) {
      await join(group.id, u.id)
      await follow(viewer.id, u.id)
      await follow(u.id, viewer.id)
    }
    expect(await friendsInGroup(group.id, viewer.id)).toBe(3)

    await prisma.block.create({ data: { blockerId: viewer.id, blockedId: a.id } })
    await prisma.block.create({ data: { blockerId: b.id, blockedId: viewer.id } })
    expect(await friendsInGroup(group.id, viewer.id)).toBe(1)
  })

  it('returns 0 when there are no other members', async () => {
    const viewer = await makeUser()
    const group = await makeGroup(viewer.id)
    expect(await friendsInGroup(group.id, viewer.id)).toBe(0)
  })
})

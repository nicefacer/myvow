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

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function uniqueSuffix() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

async function makeUser() {
  const suffix = uniqueSuffix()
  return prisma.user.create({
    data: { email: `group-social-${suffix}@test.invalid`, firstName: 'Grp', lastName: 'Social' },
    select: { id: true },
  })
}

async function makeGroup(ownerId: string) {
  const suffix = uniqueSuffix()
  return prisma.group.create({
    data: { name: `Social Group ${suffix}`, createdByUserId: ownerId, inviteCode: `inv-${suffix}` },
  })
}

function blogData(authorId: string, extra: Record<string, unknown> = {}) {
  const suffix = uniqueSuffix()
  return {
    title: `Post ${suffix}`,
    slug: `post-${suffix}`,
    excerpt: 'excerpt',
    content: 'content',
    authorId,
    categories: '[]',
    tags: '[]',
    ...extra,
  }
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => {
  await prisma.$disconnect()
})

describe('group-tagged posts schema (Slice 15c-2)', () => {
  it('stores groupId + groupOnly on a FriendPost and resolves the relation', async () => {
    const user = await makeUser()
    const group = await makeGroup(user.id)

    const post = await prisma.friendPost.create({
      data: { authorId: user.id, content: 'hello group', groupId: group.id, groupOnly: true },
      include: { group: true },
    })

    expect(post.groupId).toBe(group.id)
    expect(post.groupOnly).toBe(true)
    expect(post.group?.id).toBe(group.id)

    const back = await prisma.group.findUnique({
      where: { id: group.id },
      include: { taggedFriendPosts: true },
    })
    expect(back?.taggedFriendPosts.map((p: { id: string }) => p.id)).toEqual([post.id])
  })

  it('stores groupId + groupOnly on a BlogPost and resolves the relation', async () => {
    const user = await makeUser()
    const group = await makeGroup(user.id)

    const post = await prisma.blogPost.create({
      data: blogData(user.id, { groupId: group.id, groupOnly: true }),
      include: { group: true },
    })

    expect(post.groupId).toBe(group.id)
    expect(post.groupOnly).toBe(true)
    expect(post.group?.id).toBe(group.id)

    const back = await prisma.group.findUnique({
      where: { id: group.id },
      include: { taggedBlogPosts: true },
    })
    expect(back?.taggedBlogPosts.map((p: { id: string }) => p.id)).toEqual([post.id])
  })

  it('defaults groupId to null and groupOnly to false when omitted', async () => {
    const user = await makeUser()

    const friendPost = await prisma.friendPost.create({
      data: { authorId: user.id, content: 'untagged' },
    })
    const blogPost = await prisma.blogPost.create({ data: blogData(user.id) })

    expect(friendPost.groupId).toBeNull()
    expect(friendPost.groupOnly).toBe(false)
    expect(blogPost.groupId).toBeNull()
    expect(blogPost.groupOnly).toBe(false)
  })

  it('sets groupId to null (SetNull) on both post types when the group is deleted', async () => {
    const user = await makeUser()
    const group = await makeGroup(user.id)
    const friendPost = await prisma.friendPost.create({
      data: { authorId: user.id, content: 'tagged', groupId: group.id, groupOnly: true },
    })
    const blogPost = await prisma.blogPost.create({
      data: blogData(user.id, { groupId: group.id, groupOnly: true }),
    })

    await prisma.group.delete({ where: { id: group.id } })

    const fp = await prisma.friendPost.findUnique({ where: { id: friendPost.id } })
    const bp = await prisma.blogPost.findUnique({ where: { id: blogPost.id } })
    expect(fp).not.toBeNull()
    expect(bp).not.toBeNull()
    expect(fp.groupId).toBeNull()
    expect(bp.groupId).toBeNull()
  })
})

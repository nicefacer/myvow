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

let currentSession: any = null
jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => currentSession) }))
jest.mock('@/lib/notifications/notify', () => ({
  notify: jest.fn(async () => undefined),
  notifyMany: jest.fn(async () => undefined),
}))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { notifyMany } = require('@/lib/notifications/notify')
const { POST: createFriendPost } = require('@/app/api/friends/posts/route')
const { POST: likePost } = require('@/app/api/friends/posts/[id]/like/route')
const { GET: getFeed } = require('@/app/api/friends/feed/route')
const { GET: listBlog, POST: createBlog } = require('@/app/api/blog/route')
const { GET: getBlogPost } = require('@/app/api/blog/[slug]/route')
const { GET: postsTagged } = require('@/app/api/groups/[id]/posts-tagged/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

function uniq() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}
function req(body?: unknown, url = 'http://localhost/api/x') {
  return new Request(url, body ? { method: 'POST', body: JSON.stringify(body) } : undefined) as any
}
async function makeUser(role?: string) {
  return prisma.user.create({
    // `role` only when asked for, so the default in the schema stays the
    // default here. Pass 'ADMIN' for an author who must publish an article
    // without the approval step: POST /api/blog decides that from the role in
    // the DATABASE (userFromSession), not from the one in the session token,
    // so as(author, 'ADMIN') alone leaves the article PENDING_APPROVAL.
    data: { email: `gs-${uniq()}@test.invalid`, firstName: 'Gs', lastName: 'Test', ...(role ? { role } : {}) },
    select: { id: true, email: true },
  })
}
async function makeGroup(ownerId: string) {
  const s = uniq()
  return prisma.group.create({
    data: {
      name: `GS ${s}`,
      createdByUserId: ownerId,
      inviteCode: `gs-${s}`,
      memberships: { create: { userId: ownerId, role: 'OWNER' } },
    },
  })
}
const join = (groupId: string, userId: string) => prisma.groupMembership.create({ data: { groupId, userId } })
const as = (u: { id: string; email: string } | null, role = 'CLIENT') => {
  currentSession = u ? { user: { id: u.id, email: u.email, role } } : null
}
const params = (id: string) => ({ params: Promise.resolve({ id }) })

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) throw new Error(`connected to ${rows[0].current_database}`)
})
afterAll(async () => { await prisma.$disconnect() })
beforeEach(() => { notifyMany.mockClear(); currentSession = null })

describe('tagging a friend post to a group', () => {
  it('a member can tag; the other members are notified (not the author)', async () => {
    const author = await makeUser()
    const other = await makeUser()
    const group = await makeGroup(author.id)
    await join(group.id, other.id)

    as(author)
    const res = await createFriendPost(req({ content: 'Hello group', groupId: group.id, groupOnly: true }))
    expect(res.status).toBe(201)
    const { post } = await res.json()
    const stored = await prisma.friendPost.findUnique({ where: { id: post.id } })
    expect(stored.groupId).toBe(group.id)
    expect(stored.groupOnly).toBe(true)

    expect(notifyMany).toHaveBeenCalledTimes(1)
    const [ids, payload] = notifyMany.mock.calls[0]
    expect(ids).toEqual([other.id])
    expect(payload.category).toBe('group')
    expect(JSON.stringify(payload)).not.toContain('Hello group')
  })

  it('a non-member tagging gets 404 and nothing is stored', async () => {
    const owner = await makeUser()
    const outsider = await makeUser()
    const group = await makeGroup(owner.id)

    as(outsider)
    const res = await createFriendPost(req({ content: 'sneaky tag zzz', groupId: group.id }))
    expect(res.status).toBe(404)
    expect(await prisma.friendPost.count({ where: { authorId: outsider.id } })).toBe(0)
    expect(notifyMany).not.toHaveBeenCalled()
  })

  it('groupOnly without a groupId is a 400', async () => {
    const author = await makeUser()
    as(author)
    const res = await createFriendPost(req({ content: 'x', groupOnly: true }))
    expect(res.status).toBe(400)
    expect(await prisma.friendPost.count({ where: { authorId: author.id } })).toBe(0)
  })

  it('an untagged post still works and notifies nobody', async () => {
    const author = await makeUser()
    as(author)
    const res = await createFriendPost(req({ content: 'plain post' }))
    expect(res.status).toBe(201)
    expect(notifyMany).not.toHaveBeenCalled()
  })
})

describe('friend feed: groupOnly visibility', () => {
  it('is absent from a non-member feed and present for a member; non-group-only posts unaffected', async () => {
    const author = await makeUser()
    const member = await makeUser()
    const outsider = await makeUser()
    const group = await makeGroup(author.id)
    await join(group.id, member.id)
    await prisma.follow.create({ data: { followerId: member.id, followingId: author.id } })
    await prisma.follow.create({ data: { followerId: outsider.id, followingId: author.id } })

    as(author)
    const g = await (await createFriendPost(req({ content: 'group only body', groupId: group.id, groupOnly: true }))).json()
    const t = await (await createFriendPost(req({ content: 'tagged but open', groupId: group.id }))).json()
    const p = await (await createFriendPost(req({ content: 'plain open' }))).json()
    // Force APPROVED in case the moderation agent is unavailable offline.
    await prisma.friendPost.updateMany({ where: { authorId: author.id }, data: { moderationStatus: 'APPROVED' } })

    as(outsider)
    const outsiderIds = (await (await getFeed()).json()).posts.map((x: any) => x.id)
    expect(outsiderIds).not.toContain(g.post.id)
    expect(outsiderIds).toContain(t.post.id)
    expect(outsiderIds).toContain(p.post.id)

    as(member)
    const memberIds = (await (await getFeed()).json()).posts.map((x: any) => x.id)
    expect(memberIds).toContain(g.post.id)
    expect(memberIds).toContain(t.post.id)
    expect(memberIds).toContain(p.post.id)
  })
})

describe('blog articles: group tag + visibility', () => {
  async function publishBlog(author: { id: string; email: string }, extra: Record<string, unknown>) {
    as(author, 'ADMIN') // admin publishes directly
    const title = `Art ${uniq()}`
    const res = await createBlog(req({ title, content: 'body', excerpt: 'ex', status: 'PUBLISHED', ...extra }))
    return { res, title }
  }

  it('non-member tag -> 404 and nothing stored; groupOnly without group -> 400', async () => {
    const owner = await makeUser()
    const outsider = await makeUser()
    const group = await makeGroup(owner.id)
    const bad = await publishBlog(outsider, { groupId: group.id })
    expect(bad.res.status).toBe(404)
    expect(await prisma.blogPost.count({ where: { authorId: outsider.id } })).toBe(0)
    const bad2 = await publishBlog(outsider, { groupOnly: true })
    expect(bad2.res.status).toBe(400)
    expect(await prisma.blogPost.count({ where: { authorId: outsider.id } })).toBe(0)
  })

  it('a groupOnly article is hidden from public + non-member and shown to a member (list + single)', async () => {
    const author = await makeUser('ADMIN')
    const member = await makeUser()
    const outsider = await makeUser()
    const group = await makeGroup(author.id)
    await join(group.id, member.id)

    const { res } = await publishBlog(author, { groupId: group.id, groupOnly: true })
    expect(res.status).toBe(201)
    const { post } = await res.json()
    expect(post.groupOnly).toBe(true)
    expect(notifyMany).toHaveBeenCalledTimes(1)
    expect(notifyMany.mock.calls[0][0]).toEqual([member.id])

    const listUrl = 'http://localhost/api/blog?limit=100'
    const slugs = async () => (await (await listBlog(req(undefined, listUrl))).json()).posts.map((x: any) => x.slug)

    as(null)
    expect(await slugs()).not.toContain(post.slug)
    expect((await getBlogPost(req(), { params: Promise.resolve({ slug: post.slug }) })).status).toBe(404)

    as(outsider)
    expect(await slugs()).not.toContain(post.slug)
    expect((await getBlogPost(req(), { params: Promise.resolve({ slug: post.slug }) })).status).toBe(404)

    as(member)
    expect(await slugs()).toContain(post.slug)
    expect((await getBlogPost(req(), { params: Promise.resolve({ slug: post.slug }) })).status).toBe(200)
  })

  it('a tagged-but-not-groupOnly article stays public', async () => {
    const author = await makeUser('ADMIN')
    const group = await makeGroup(author.id)
    const { res } = await publishBlog(author, { groupId: group.id })
    const { post } = await res.json()
    as(null)
    const slugs = (await (await listBlog(req(undefined, 'http://localhost/api/blog?limit=100'))).json()).posts.map((x: any) => x.slug)
    expect(slugs).toContain(post.slug)
  })
})

describe('GET /api/groups/[id]/posts-tagged', () => {
  it('is member-only (404 for non-members) and lists the tagged posts', async () => {
    const author = await makeUser('ADMIN')
    const member = await makeUser()
    const outsider = await makeUser()
    const group = await makeGroup(author.id)
    await join(group.id, member.id)

    as(author)
    const fp = await (await createFriendPost(req({ content: 'tagged friend post', groupId: group.id }))).json()
    await prisma.friendPost.update({ where: { id: fp.post.id }, data: { moderationStatus: 'APPROVED' } })
    as(author, 'ADMIN')
    const art = await (await createBlog(req({ title: `Tagged ${uniq()}`, content: 'b', excerpt: 'e', status: 'PUBLISHED', groupId: group.id }))).json()

    as(outsider)
    expect((await postsTagged(req(), params(group.id))).status).toBe(404)
    as(null)
    expect((await postsTagged(req(), params(group.id))).status).toBe(401)

    as(member)
    const res = await postsTagged(req(), params(group.id))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.friendPosts.map((p: any) => p.id)).toContain(fp.post.id)
    expect(body.articles.map((a: any) => a.id)).toContain(art.post.id)
  })
})

describe('like route: group-only gate', () => {
  it('a non-member cannot like a groupOnly post (404, likeCount unchanged); a member can; bogus id is 404', async () => {
    const author = await makeUser()
    const member = await makeUser()
    const outsider = await makeUser()
    const group = await makeGroup(author.id)
    await join(group.id, member.id)

    as(author)
    const g = await (await createFriendPost(req({ content: 'like gate body', groupId: group.id, groupOnly: true }))).json()
    await prisma.friendPost.update({ where: { id: g.post.id }, data: { moderationStatus: 'APPROVED' } })

    as(outsider)
    expect((await likePost(req({}), params(g.post.id))).status).toBe(404)
    expect(await prisma.friendPostLike.count({ where: { postId: g.post.id } })).toBe(0)
    expect((await prisma.friendPost.findUnique({ where: { id: g.post.id } })).likeCount).toBe(0)

    as(member)
    const ok = await likePost(req({}), params(g.post.id))
    expect(ok.status).toBe(200)
    expect((await ok.json()).liked).toBe(true)
    expect((await prisma.friendPost.findUnique({ where: { id: g.post.id } })).likeCount).toBe(1)

    expect((await likePost(req({}), params('no-such-post'))).status).toBe(404)
  })
})

describe('posts-tagged: blocked authors', () => {
  it('excludes posts by a user the viewer blocked (and one who blocked the viewer)', async () => {
    const owner = await makeUser()
    const viewer = await makeUser()
    const blockedByViewer = await makeUser()
    const blocksViewer = await makeUser()
    const fine = await makeUser()
    const group = await makeGroup(owner.id)
    for (const u of [viewer, blockedByViewer, blocksViewer, fine]) await join(group.id, u.id)
    await prisma.block.create({ data: { blockerId: viewer.id, blockedId: blockedByViewer.id } })
    await prisma.block.create({ data: { blockerId: blocksViewer.id, blockedId: viewer.id } })

    const mk = async (u: { id: string }, content: string) =>
      prisma.friendPost.create({ data: { authorId: u.id, content, groupId: group.id, moderationStatus: 'APPROVED' } })
    const a = await mk(blockedByViewer, 'from blocked')
    const b = await mk(blocksViewer, 'from blocker')
    const c = await mk(fine, 'from fine')

    as(viewer)
    const body = await (await postsTagged(req(), params(group.id))).json()
    const ids = body.friendPosts.map((p: any) => p.id)
    expect(ids).toContain(c.id)
    expect(ids).not.toContain(a.id)
    expect(ids).not.toContain(b.id)
  })
})

describe('notification resilience + privacy', () => {
  it('create still succeeds when notifyMany rejects; title is generic (no group name)', async () => {
    const author = await makeUser()
    const other = await makeUser()
    const group = await makeGroup(author.id)
    await join(group.id, other.id)

    notifyMany.mockRejectedValueOnce(new Error('push down'))
    as(author)
    const res = await createFriendPost(req({ content: 'resilient', groupId: group.id }))
    expect(res.status).toBe(201)

    notifyMany.mockClear()
    const res2 = await createFriendPost(req({ content: 'generic title', groupId: group.id }))
    expect(res2.status).toBe(201)
    const payload = notifyMany.mock.calls[0][1]
    expect(payload.title).toBe('New post in your group')
    expect(JSON.stringify(payload)).not.toContain(group.name)
  })

  it('the author sees their own groupOnly post in their feed', async () => {
    const author = await makeUser()
    const group = await makeGroup(author.id)
    as(author)
    const g = await (await createFriendPost(req({ content: 'mine only', groupId: group.id, groupOnly: true }))).json()
    await prisma.friendPost.update({ where: { id: g.post.id }, data: { moderationStatus: 'APPROVED' } })
    const ids = (await (await getFeed()).json()).posts.map((x: any) => x.id)
    expect(ids).toContain(g.post.id)
  })
})

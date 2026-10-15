/**
 * @jest-environment node
 */

/**
 * The coach-forum library against a real Postgres, with the AI moderation agent
 * mocked to APPROVED. Proves the things only a database shows: membership gating
 * (non-member and banned refused), the approval flow, owner-only moderation,
 * like/repost/comment counters and engagement, and forum-scoped search.
 *
 * DATABASE_URL is repointed at myvow_test before anything importing @/lib/prisma
 * is required. Run `npm run test:db:reset` first.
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

jest.mock('@/lib/ai/agents', () => ({
  moderateCommunityContent: jest.fn(async () => ({ status: 'APPROVED' as const, reason: null })),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const access = require('@/lib/coach-forum/access') as typeof import('@/lib/coach-forum/access')
const posts = require('@/lib/coach-forum/posts') as typeof import('@/lib/coach-forum/posts')
const forum = require('@/lib/coach-forum/forum') as typeof import('@/lib/coach-forum/forum')
const search = require('@/lib/coach-forum/search') as typeof import('@/lib/coach-forum/search')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeCoach(tag: string) {
  const user = await prisma.user.create({
    data: { email: `forum-coach-${tag}-${run}@example.test`, firstName: 'Coach', lastName: tag, role: 'COACH' },
    select: { id: true },
  })
  await prisma.coachProfile.create({
    data: {
      userId: user.id,
      handle: `forum-${tag}-${run}`,
      displayName: `Coach ${tag}`,
      title: 'Therapist',
      about: 'about',
    },
  })
  return user.id
}

async function makeMember(tag: string) {
  const user = await prisma.user.create({
    data: { email: `forum-member-${tag}-${run}@example.test`, firstName: 'Mem', lastName: tag, role: 'MEMBER' },
    select: { id: true, email: true },
  })
  return user
}

describe('ownerForumFor', () => {
  it('lazily creates one forum per coach and returns null for non-coaches', async () => {
    const coachId = await makeCoach('lazy')
    const f1 = await access.ownerForumFor(coachId)
    const f2 = await access.ownerForumFor(coachId)
    expect(f1?.id).toBeTruthy()
    expect(f2?.id).toBe(f1?.id)

    const member = await makeMember('notcoach')
    expect(await access.ownerForumFor(member.id)).toBeNull()
  })
})

describe('membership gating', () => {
  it('refuses non-members and banned members, allows active members and owner', async () => {
    const coachId = await makeCoach('gate')
    const f = (await access.ownerForumFor(coachId))!
    const stranger = await makeMember('stranger')
    const client = await makeMember('client')

    // Non-member cannot post.
    await expect(posts.createPost(f.id, stranger.id, { title: 'Hi', content: 'x' })).rejects.toMatchObject({
      status: 404,
    })

    // Add the client; now they can.
    await forum.addMemberByEmail(f.id, client.email)
    const ok = await posts.createPost(f.id, client.id, { title: 'Hello', content: 'my first post' })
    expect(ok.moderationStatus).toBe('APPROVED')

    // Owner can always post.
    const ownerPost = await posts.createPost(f.id, coachId, { title: 'Welcome', content: 'welcome all' })
    expect(ownerPost.moderationStatus).toBe('APPROVED')

    // Ban the client; posting is refused.
    await forum.setMemberStatus(f.id, client.id, 'BANNED')
    await expect(posts.createPost(f.id, client.id, { title: 'Again', content: 'nope' })).rejects.toMatchObject({
      status: 403,
    })
  })

  it('addMemberByEmail rejects an unknown email', async () => {
    const coachId = await makeCoach('unknownemail')
    const f = (await access.ownerForumFor(coachId))!
    await expect(forum.addMemberByEmail(f.id, `nobody-${run}@nowhere.test`)).rejects.toMatchObject({ status: 404 })
  })
})

describe('approval flow', () => {
  it('holds a member post when approval is required, until the coach approves', async () => {
    const coachId = await makeCoach('approve')
    const f = (await access.ownerForumFor(coachId))!
    await forum.updateSettings(f.id, { postApprovalRequired: true })
    const client = await makeMember('approveclient')
    const other = await makeMember('approveother')
    await forum.addMemberByEmail(f.id, client.email)
    await forum.addMemberByEmail(f.id, other.email)

    const post = await posts.createPost(f.id, client.id, { title: 'Pending one', content: 'hold me' })
    expect(post.moderationStatus).toBe('PENDING')

    // Another member does not see it yet.
    const otherFeed = await posts.listPosts(f.id, other.id)
    expect(otherFeed.find((p) => p.id === post.id)).toBeUndefined()
    // The author sees their own pending post.
    const authorFeed = await posts.listPosts(f.id, client.id)
    expect(authorFeed.find((p) => p.id === post.id)).toBeTruthy()

    await forum.approvePost(f.id, post.id)
    const afterFeed = await posts.listPosts(f.id, other.id)
    expect(afterFeed.find((p) => p.id === post.id)).toBeTruthy()
  })
})

describe('owner-only moderation', () => {
  it('a different coach cannot moderate this forum', async () => {
    const coachA = await makeCoach('modA')
    const coachB = await makeCoach('modB')
    const fA = (await access.ownerForumFor(coachA))!
    const fB = (await access.ownerForumFor(coachB))!
    const post = await posts.createPost(fA.id, coachA, { title: 'A post', content: 'x' })

    // deletePost is scoped to the forum id; using fB's id does not find A's post.
    await expect(forum.deletePost(fB.id, post.id)).rejects.toMatchObject({ status: 404 })
    // And B's role in A's forum is NONE.
    expect(await access.viewerRoleFor(fA.id, coachB)).toBe('NONE')
    expect(await access.viewerRoleFor(fA.id, coachA)).toBe('OWNER')
  })
})

describe('engagement', () => {
  it('like toggles and counts, comment increments, repost increments', async () => {
    const coachId = await makeCoach('eng')
    const f = (await access.ownerForumFor(coachId))!
    const client = await makeMember('engclient')
    await forum.addMemberByEmail(f.id, client.email)
    const post = await posts.createPost(f.id, coachId, { title: 'Engage', content: 'react to me' })

    const liked = await posts.toggleLike(f.id, post.id, client.id)
    expect(liked.liked).toBe(true)
    await posts.createComment(f.id, post.id, client.id, 'Great post!')
    await posts.repost(f.id, post.id, client.id, 'sharing this')

    const row = await prisma.coachForumPost.findUnique({
      where: { id: post.id },
      select: { likeCount: true, commentCount: true, repostCount: true, engagementScore: true },
    })
    expect(row).toMatchObject({ likeCount: 1, commentCount: 1, repostCount: 1 })
    expect(row?.engagementScore).toBe(posts.scoreFor(1, 1, 1))

    // Unlike.
    const unliked = await posts.toggleLike(f.id, post.id, client.id)
    expect(unliked.liked).toBe(false)
    const after = await prisma.coachForumPost.findUnique({ where: { id: post.id }, select: { likeCount: true } })
    expect(after?.likeCount).toBe(0)
  })
})

describe('categories and search', () => {
  it('creates categories and searches within the forum only', async () => {
    const coachId = await makeCoach('search')
    const otherCoachId = await makeCoach('searchother')
    const f = (await access.ownerForumFor(coachId))!
    const fOther = (await access.ownerForumFor(otherCoachId))!

    const cat = await forum.createCategory(f.id, 'Communication')
    expect(cat.slug).toBe('communication')

    await posts.createPost(f.id, coachId, { title: 'Rebuilding trust after conflict', content: 'about trust', categoryId: cat.id })
    await posts.createPost(f.id, coachId, { title: 'Weekly check-in', content: 'trust exercise inside' })
    await posts.createPost(fOther.id, otherCoachId, { title: 'Trust in another forum', content: 'should not appear' })

    const results = await search.searchPosts(f.id, 'trust')
    expect(results.length).toBe(2)
    // The title match ranks above the body-only match.
    expect(results[0].title).toBe('Rebuilding trust after conflict')

    const auto = await search.autocompletePosts(f.id, 'reb')
    expect(auto.find((p) => p.title === 'Rebuilding trust after conflict')).toBeTruthy()
  })
})

describe('settings toggles are enforced', () => {
  it('membersCanPost=false blocks a member post/repost but not the owner', async () => {
    const coachId = await makeCoach('nopost')
    const f = (await access.ownerForumFor(coachId))!
    const client = await makeMember('nopostclient')
    await forum.addMemberByEmail(f.id, client.email)
    const seed = await posts.createPost(f.id, coachId, { title: 'Seed', content: 'seed' })
    await prisma.coachForum.update({ where: { id: f.id }, data: { membersCanPost: false } })

    await expect(posts.createPost(f.id, client.id, { title: 'Nope', content: 'x' })).rejects.toMatchObject({
      status: 403,
    })
    await expect(posts.repost(f.id, seed.id, client.id, 'x')).rejects.toMatchObject({ status: 403 })
    // Comments and likes are governed by their own toggles, not membersCanPost.
    await expect(posts.createComment(f.id, seed.id, client.id, 'still ok')).resolves.toBeTruthy()
    const ownerPost = await posts.createPost(f.id, coachId, { title: 'Owner ok', content: 'x' })
    expect(ownerPost.moderationStatus).toBe('APPROVED')
  })

  it('allowComments=false blocks a member comment but not the owner', async () => {
    const coachId = await makeCoach('nocomment')
    const f = (await access.ownerForumFor(coachId))!
    const client = await makeMember('nocommentclient')
    await forum.addMemberByEmail(f.id, client.email)
    const post = await posts.createPost(f.id, coachId, { title: 'Thread', content: 'x' })
    await prisma.coachForum.update({ where: { id: f.id }, data: { allowComments: false } })

    await expect(posts.createComment(f.id, post.id, client.id, 'hi')).rejects.toMatchObject({ status: 403 })
    await expect(posts.createComment(f.id, post.id, coachId, 'owner reply')).resolves.toBeTruthy()
  })

  it('isActive=false hides the forum from the member list and refuses member writes, owner keeps access', async () => {
    const coachId = await makeCoach('inactive')
    const f = (await access.ownerForumFor(coachId))!
    const client = await makeMember('inactiveclient')
    await forum.addMemberByEmail(f.id, client.email)
    const post = await posts.createPost(f.id, coachId, { title: 'Thread', content: 'x' })

    expect((await access.memberForumsFor(client.id)).map((x) => x.id)).toContain(f.id)
    await prisma.coachForum.update({ where: { id: f.id }, data: { isActive: false } })
    expect((await access.memberForumsFor(client.id)).map((x) => x.id)).not.toContain(f.id)

    await expect(posts.createPost(f.id, client.id, { title: 'No', content: 'x' })).rejects.toMatchObject({ status: 403 })
    await expect(posts.createComment(f.id, post.id, client.id, 'no')).rejects.toMatchObject({ status: 403 })
    await expect(posts.toggleLike(f.id, post.id, client.id)).rejects.toMatchObject({ status: 403 })
    // Role is identity: the owner is still OWNER and can still post.
    expect(await access.viewerRoleFor(f.id, coachId)).toBe('OWNER')
    await expect(posts.createPost(f.id, coachId, { title: 'Owner', content: 'x' })).resolves.toBeTruthy()
  })
})

// Releases this file's Prisma pool, as the other integration suites do. Suites
// share one worker, so a pool left open here stays open for the rest of the
// run; eighteen such files peaked at 108 connections against Postgres's
// default max_connections of 100, which is why suites failed intermittently
// with "too many clients already" and the failing set moved between runs.
afterAll(async () => {
  await prisma.$disconnect()
})

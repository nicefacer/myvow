/**
 * @jest-environment node
 */

/**
 * Slice 25b against a real Postgres: the notices a coach (and her clients and
 * the admins) actually receive, end to end through notify() into the
 * notifications table. Email is mocked; push is unconfigured.
 *
 * DATABASE_URL is repointed at myvow_test before anything importing
 * @/lib/prisma is required. Run `npm run test:db:reset` first.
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
delete process.env.VAPID_PUBLIC_KEY
delete process.env.VAPID_PRIVATE_KEY

jest.mock('@/lib/email', () => ({ sendNotificationEmail: jest.fn(async () => undefined) }))
jest.mock('@/lib/ai/agents', () => ({
  moderateCommunityContent: jest.fn(async () => ({ status: 'APPROVED' as const, reason: null })),
}))

/* eslint-disable @typescript-eslint/no-require-imports */
const { prisma } = require('@/lib/prisma') as typeof import('@/lib/prisma')
const emit = require('@/lib/notifications/emit') as typeof import('@/lib/notifications/emit')
const { loadAlerts } = require('@/lib/notifications/alerts') as typeof import('@/lib/notifications/alerts')
const access = require('@/lib/coach-forum/access') as typeof import('@/lib/coach-forum/access')
const forum = require('@/lib/coach-forum/forum') as typeof import('@/lib/coach-forum/forum')
const posts = require('@/lib/coach-forum/posts') as typeof import('@/lib/coach-forum/posts')
/* eslint-enable @typescript-eslint/no-require-imports */

const run = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

async function makeUser(tag: string, role: string) {
  return prisma.user.create({
    data: { email: `nf-${tag}-${run}@example.test`, firstName: 'N', lastName: tag, role: role as never },
    select: { id: true, email: true },
  })
}

async function makeCoach(tag: string) {
  const user = await makeUser(tag, 'COACH')
  await prisma.coachProfile.create({
    data: { userId: user.id, handle: `nf-${tag}-${run}`, displayName: `Coach ${tag}`, title: 'Coach', about: 'about' },
  })
  return user
}

const notices = (userId: string) =>
  prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })

describe('direct messages (coalesced)', () => {
  it('notifies the other participant once per unread burst, then again after they read it', async () => {
    const a = await makeUser('dm-a', 'MEMBER')
    const coach = await makeCoach('dm-coach')
    const convo = await prisma.conversation.create({
      data: { participants: { create: [{ userId: a.id }, { userId: coach.id }] } },
    })

    await emit.notifyDirectMessage(convo.id, a.id)
    await emit.notifyDirectMessage(convo.id, a.id)
    await emit.notifyDirectMessage(convo.id, a.id)

    let coachNotices = await notices(coach.id)
    expect(coachNotices).toHaveLength(1)
    expect(coachNotices[0]).toMatchObject({
      category: 'chat',
      severity: 'INFO',
      link: `/coach/provider-dashboard/messages?conversation=${convo.id}`,
    })
    expect(await notices(a.id)).toHaveLength(0)

    await prisma.notification.updateMany({ where: { userId: coach.id }, data: { isRead: true } })
    await emit.notifyDirectMessage(convo.id, a.id)
    coachNotices = await notices(coach.id)
    expect(coachNotices).toHaveLength(2)
  })
})

describe('coach forum activity', () => {
  it('tells the coach about a member post, and the author (not the commenter) about a reply', async () => {
    const coach = await makeCoach('forum')
    const forumRow = await access.ownerForumFor(coach.id)
    const member = await makeUser('forum-member', 'MEMBER')
    const replier = await makeUser('forum-replier', 'MEMBER')
    await forum.addMemberByEmail(forumRow!.id, member.email)
    await forum.addMemberByEmail(forumRow!.id, replier.email)

    const post = await posts.createPost(forumRow!.id, member.id, { title: 'Hello', content: 'First post' })
    const coachAfterPost = await notices(coach.id)
    expect(coachAfterPost).toHaveLength(1)
    expect(coachAfterPost[0]).toMatchObject({
      category: 'community',
      title: 'New post in your forum',
      link: '/coach/provider-dashboard/community',
    })

    await posts.createComment(forumRow!.id, post.id, replier.id, 'Welcome!')
    expect((await notices(member.id)).map((n) => n.title)).toEqual(['New comment'])
    expect((await notices(member.id))[0].link).toBe('/client/dashboard/coach-forums')
    expect(await notices(replier.id)).toHaveLength(0)
    expect((await notices(coach.id)).map((n) => n.title)).toEqual(['New post in your forum', 'New comment'])
  })

  it('makes a post held for approval an ACTION alert, and the coach\'s own post silent', async () => {
    const coach = await makeCoach('forum-approval')
    const forumRow = await access.ownerForumFor(coach.id)
    await forum.updateSettings(forumRow!.id, { postApprovalRequired: true })
    const member = await makeUser('forum-approval-member', 'MEMBER')
    await forum.addMemberByEmail(forumRow!.id, member.email)

    await posts.createPost(forumRow!.id, coach.id, { title: 'Mine', content: 'From the coach' })
    expect(await notices(coach.id)).toHaveLength(0)

    await posts.createPost(forumRow!.id, member.id, { title: 'Please approve', content: 'Body' })
    const [held] = await notices(coach.id)
    expect(held).toMatchObject({ severity: 'ACTION', title: 'A forum post needs your approval' })

    const alerts = await loadAlerts(coach.id)
    expect(alerts.total).toBe(1)
    expect(alerts.rows[0].title).toBe('A forum post needs your approval')
  })
})

describe('admin queues', () => {
  it('reaches every admin, and staff only when asked', async () => {
    const admin = await makeUser('q-admin', 'ADMIN')
    const staff = await makeUser('q-staff', 'STAFF')

    await emit.notifyAdmins({ severity: 'ACTION', title: `Queue ${run}`, message: 'm', link: '/admin/promotions' })
    expect((await notices(admin.id)).some((n) => n.title === `Queue ${run}` && n.category === 'admin')).toBe(true)
    expect((await notices(staff.id)).some((n) => n.title === `Queue ${run}`)).toBe(false)

    await emit.notifyAdmins({ title: `Staff queue ${run}`, message: 'm' }, { staff: true })
    expect((await notices(staff.id)).some((n) => n.title === `Staff queue ${run}`)).toBe(true)
  })
})

describe('loadAlerts', () => {
  it('counts only the reader\'s own unread ACTION/URGENT notices', async () => {
    const me = await makeUser('alerts-me', 'COACH')
    const other = await makeUser('alerts-other', 'COACH')
    await prisma.notification.createMany({
      data: [
        { userId: me.id, type: 'bookings', category: 'bookings', severity: 'ACTION', title: 'a1', message: 'm' },
        { userId: me.id, type: 'admin', category: 'admin', severity: 'URGENT', title: 'a2', message: 'm' },
        { userId: me.id, type: 'chat', category: 'chat', severity: 'INFO', title: 'info', message: 'm' },
        { userId: me.id, type: 'bookings', category: 'bookings', severity: 'ACTION', title: 'read', message: 'm', isRead: true },
        { userId: other.id, type: 'bookings', category: 'bookings', severity: 'ACTION', title: 'theirs', message: 'm' },
      ],
    })
    const alerts = await loadAlerts(me.id)
    expect(alerts.total).toBe(2)
    expect(alerts.rows.map((r) => r.title).sort()).toEqual(['a1', 'a2'])
  })
})

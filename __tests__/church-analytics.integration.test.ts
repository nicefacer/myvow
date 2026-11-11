/**
 * @jest-environment node
 */

/**
 * The church dashboard against a real database with a congregation whose
 * every number is known in advance.
 *
 * The paused version of this page showed floor(members * 0.4) + 1 as "Using
 * Prep Tools". The only defence against that kind of figure is a test that
 * builds the data, renders the page, and checks each number against what was
 * built -- so that is what this does.
 */
const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

process.env.DATABASE_URL = testDatabaseUrl()

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('next/navigation', () => ({
  redirect: jest.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`)
  }),
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
}))

/* eslint-disable @typescript-eslint/no-var-requires */
const { renderToStaticMarkup } = require('react-dom/server')
const { getServerSession } = require('next-auth')
const { prisma } = require('@/lib/prisma')
const analytics = require('@/lib/church/analytics')
const ChurchDashboardPage = require('@/app/church/dashboard/page').default
const { POST: cronPost } = require('@/app/api/cron/church-metrics/route')
const { CHURCH_TIERS } = require('@/lib/pricing')
const { SELLABLE_CHURCH_TIERS } = require('@/lib/church/billing-plans')
/* eslint-enable @typescript-eslint/no-var-requires */

const DAY = 24 * 60 * 60 * 1000
const RUN = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`
let seq = 0

async function makeUser(tag: string): Promise<{ id: string; subjectId: string; email: string }> {
  seq++
  return prisma.user.create({
    data: {
      email: `church-analytics-${RUN}-${tag}-${seq}@test.invalid`,
      firstName: 'Fixture',
      lastName: `${tag}${seq}`,
    },
    select: { id: true, subjectId: true, email: true },
  })
}

async function makeCourse(tag: string, shown: boolean) {
  const course = await prisma.course.create({
    data: {
      slug: `ca-${RUN}-${tag}`,
      title: `Fixture ${tag}`,
      description: 'fixture',
      singlePriceCents: 1000,
      currency: 'USD',
      isPublished: true,
      shownInChurchAggregates: shown,
    },
    select: { id: true },
  })
  const mod = await prisma.courseModule.create({
    data: { courseId: course.id, position: 1, title: 'm', bodyMarkdown: 'm' },
    select: { id: true },
  })
  const question = await prisma.courseQuestion.create({
    data: { moduleId: mod.id, position: 1, kind: 'REFLECTION', prompt: 'q', points: 0 },
    select: { id: true },
  })
  return { courseId: course.id, moduleId: mod.id, questionId: question.id }
}

type Course = Awaited<ReturnType<typeof makeCourse>>

async function enrol(course: Course, subjectId: string) {
  seq++
  return prisma.courseEnrollment.create({
    data: {
      courseId: course.courseId,
      purchaserSubjectId: subjectId,
      tier: 'SINGLE',
      seatCount: 1,
      paidCents: 1000,
      currency: 'USD',
      gatewayPaymentRef: `ca-${RUN}-${seq}`,
      status: 'ACTIVE',
    },
    select: { id: true },
  })
}

/** A module completion `daysAgo` days ago. */
async function progressed(course: Course, subjectId: string, daysAgo: number) {
  const e = await enrol(course, subjectId)
  await prisma.courseProgress.create({
    data: {
      enrollmentId: e.id,
      subjectId,
      moduleId: course.moduleId,
      completedAt: new Date(Date.now() - daysAgo * DAY),
    },
  })
}

/** An answered question `daysAgo` days ago, with no module completion. */
async function answered(course: Course, subjectId: string, daysAgo: number) {
  const e = await enrol(course, subjectId)
  await prisma.courseAnswer.create({
    data: {
      enrollmentId: e.id,
      subjectId,
      questionId: course.questionId,
      answeredAt: new Date(Date.now() - daysAgo * DAY),
    },
  })
}

async function makeChurch(tag: string, extra: Record<string, unknown> = {}) {
  return prisma.church.create({
    data: { name: `Fixture Church ${tag}`, slug: `ca-${RUN}-${tag}`, ...extra },
    select: { id: true },
  })
}

async function join(
  churchId: string,
  userId: string,
  status: 'INVITED' | 'ACTIVE' | 'REMOVED' = 'ACTIVE',
  role: 'MEMBER' | 'ADMIN' = 'MEMBER'
) {
  await prisma.churchMembership.create({
    data: {
      churchId,
      userId,
      status,
      role,
      acceptedAt: status === 'ACTIVE' ? new Date(Date.now() - 90 * DAY) : null,
    },
  })
}

/** An ADMIN (who is also an active member) plus `n - 1` active members. */
async function congregation(churchId: string, n: number, tag: string) {
  const admin = await makeUser(`${tag}-admin`)
  await join(churchId, admin.id, 'ACTIVE', 'ADMIN')
  const members = [admin]
  for (let i = 1; i < n; i++) {
    const u = await makeUser(tag)
    await join(churchId, u.id)
    members.push(u)
  }
  return { admin, members }
}

async function renderAs(email: string): Promise<string> {
  ;(getServerSession as jest.Mock).mockResolvedValue({ user: { email } })
  // The page takes Next's searchParams promise (it reads ?billing= for the
  // checkout notice). Called with nothing it fails destructuring before a
  // single assertion runs, which reads as seven broken dashboards.
  const element = await ChurchDashboardPage({ searchParams: Promise.resolve({}) })
  return renderToStaticMarkup(element)
}

/** The text inside the <dd> of a data-figure block. */
function figure(html: string, name: string): string {
  const m = html.match(
    new RegExp(`data-figure="${name}"[^>]*>[\\s\\S]*?<dd[^>]*>([\\s\\S]*?)</dd>`)
  )
  if (!m) throw new Error(`figure ${name} not rendered`)
  return m[1].trim()
}

function billing(html: string, name: string): string {
  const m = html.match(new RegExp(`data-billing="${name}"[^>]*>([\\s\\S]*?)</dd>`))
  if (!m) throw new Error(`billing ${name} not rendered`)
  return m[1].trim()
}

let visible: Course
let hidden: Course

// Church A: 14 active members, 12 of them using a visible course -> the
// complement is 2, so the 12 must be withheld as well.
let churchA: string
let adminA: string
// Church B: 25 active members, 13 using -> 13 and 12, both shown.
let churchB: string
let adminB: string
// Church C: 30 active members, 0 using -> withheld, never "0".
let adminC: string

beforeAll(async () => {
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as {
    current_database: string
  }[]
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${rows[0].current_database}".`)
  }

  visible = await makeCourse('visible', true)
  hidden = await makeCourse('hidden', false)

  // ---- Church A
  const a = await makeChurch('a', { subscriptionTier: 'Standard', maxMemberLicenses: 50 })
  churchA = a.id
  const ca = await congregation(churchA, 14, 'a')
  adminA = ca.admin.email
  // 10 by module completion, 2 by answering only: both kinds count.
  for (const m of ca.members.slice(0, 10)) await progressed(visible, m.subjectId, 3)
  for (const m of ca.members.slice(10, 12)) await answered(visible, m.subjectId, 5)
  // Member 13: only a course NOT marked for church aggregates. Not counted.
  await progressed(hidden, ca.members[12].subjectId, 1)
  // Member 14: used the visible course 40 days ago. Outside the window.
  await progressed(visible, ca.members[13].subjectId, 40)
  // Not active members, all using the visible course. None counted.
  const invited = await makeUser('a-invited')
  await join(churchA, invited.id, 'INVITED')
  await progressed(visible, invited.subjectId, 1)
  const removed = await makeUser('a-removed')
  await join(churchA, removed.id, 'REMOVED')
  await progressed(visible, removed.subjectId, 1)
  const outsider = await makeUser('a-outsider')
  await progressed(visible, outsider.subjectId, 1)
  // A deleted user with an ACTIVE membership is not an active member.
  const deleted = await makeUser('a-deleted')
  await join(churchA, deleted.id)
  await prisma.user.update({ where: { id: deleted.id }, data: { deletedAt: new Date() } })

  // Sermons: 2 indexed; a pending one and a taken-down one do not count.
  for (const [title, status, takedownAt] of [
    ['ready 1', 'READY', null],
    ['ready 2', 'READY', null],
    ['pending', 'PENDING', null],
    ['taken down', 'READY', new Date()],
  ] as const) {
    await prisma.sermon.create({
      data: { churchId: churchA, title, sourceType: 'TEXT', status, takedownAt },
    })
  }

  // ---- Church B
  const b = await makeChurch('b', { subscriptionTier: 'Ministry', maxMemberLicenses: 120 })
  churchB = b.id
  const cb = await congregation(churchB, 25, 'b')
  adminB = cb.admin.email
  for (const m of cb.members.slice(0, 13)) await progressed(visible, m.subjectId, 2)

  // ---- Church C
  const c = await makeChurch('c')
  const cc = await congregation(c.id, 30, 'c')
  adminC = cc.admin.email
  // No engagement at all in C: the page must say withheld, not 0.
}, 120_000)

afterAll(async () => {
  await prisma.$disconnect()
})

describe('the rendered dashboard', () => {
  it('shows church B its real counts', async () => {
    const html = await renderAs(adminB)
    expect(figure(html, 'active-members')).toBe('25')
    expect(figure(html, 'using-courses')).toBe('13')
    expect(figure(html, 'sermons-indexed')).toBe('0')
    expect(html).not.toContain('Withheld because')
  })

  it('withholds church A under complementary suppression, and counts sermons truly', async () => {
    const html = await renderAs(adminA)
    expect(figure(html, 'active-members')).toBe('14')
    expect(figure(html, 'using-courses')).toBe('Withheld')
    expect(html).toContain('Withheld because')
    expect(figure(html, 'sermons-indexed')).toBe('2')
    // The unsuppressed value exists and is what the fixture says -- the page
    // just may not show it.
    const counts = await analytics.churchEngagementCounts(churchA, new Date())
    expect(counts).toEqual({ activeMembers: 14, usingCourses: 12 })
  })

  it('withholds a zero rather than rendering it (church C)', async () => {
    const html = await renderAs(adminC)
    expect(figure(html, 'active-members')).toBe('30')
    expect(figure(html, 'using-courses')).toBe('Withheld')
  })

  it('renders exactly the three permitted figures and no care, crisis or escalation count', async () => {
    const html = await renderAs(adminB)
    const names = Array.from(html.matchAll(/data-figure="([a-z-]+)"/g)).map((m) => m[1])
    expect(names).toEqual(['active-members', 'using-courses', 'sermons-indexed'])
    const labels = Array.from(html.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>/g))
      .map((m) => m[1])
      .join(' | ')
    expect(labels).not.toMatch(/counsel|pastoral|care|crisis|escalat|restoration|conflict/i)
  })

  it('keeps the privacy promise and names the floor', async () => {
    const html = await renderAs(adminB)
    expect(html).toContain('MyVow does not show you what your members do here.')
    expect(html).toContain('fewer than 11 members is withheld')
  })

  it('shows the stored plan and licences, says there is no paid plan, and invents nothing', async () => {
    const html = await renderAs(adminB)
    // Neither church has a Stripe subscription, so the panel says so and
    // offers the plans. (It used to read 'Billing is not connected yet',
    // before Stripe Checkout existed.)
    expect(billing(html, 'status')).toBe('No paid plan yet')
    expect(billing(html, 'plan')).toBe('Ministry')
    expect(billing(html, 'licences')).toBe('120')
    const a = await renderAs(adminA)
    expect(billing(a, 'status')).toBe('No paid plan yet')
    expect(billing(a, 'plan')).toBe('Standard')
    expect(billing(a, 'licences')).toBe('50')

    // "Invents nothing" is the point of this test, and the subscribe panel now
    // legitimately prints the published prices -- so rather than banning every
    // dollar figure, every figure on the page must BE one of the configured
    // tier prices. A made-up amount, or a real one that drifted from
    // src/lib/pricing.ts, still fails here.
    const allowedPrices = SELLABLE_CHURCH_TIERS.map(
      (id: string) => CHURCH_TIERS.find((t: { id: string; price: string }) => t.id === id)!.price
    )
    for (const s of [a, html]) {
      expect(s).not.toContain('4242')
      for (const amount of s.match(/\$\s?[\d,]+/g) ?? []) {
        expect(allowedPrices).toContain(amount)
      }
      // No invented account state: no next-billing date, no card on file, and
      // no portal button while there is no plan to manage.
      expect(s).not.toMatch(/Oct 1|Next Billing|Manage Billing/)
      expect(s).not.toMatch(/<button[^>]*>\s*Manage/)
    }
  })

  it('shows no one else the dashboard', async () => {
    const stranger = await makeUser('stranger')
    const html = await renderAs(stranger.email)
    expect(html).toContain('You do not administer a church on MyVow.')
    expect(html).not.toContain('data-figure')
  })
})

describe('the daily rollup', () => {
  const yesterday = () => new Date(Date.now() - DAY)

  it('writes the same counts, leaves the forbidden columns NULL, and is idempotent', async () => {
    await analytics.rollupChurchDay(churchA, yesterday())
    await analytics.rollupChurchDay(churchA, yesterday())
    const rows = await prisma.churchDashboardMetric.findMany({ where: { churchId: churchA } })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      activeUsersCount: 14,
      preMaritalSessionsCount: 12,
      marriageRestorationSessionsCount: null,
      conflictResolutionSessionsCount: null,
      escalationsToHumanCount: null,
    })
    expect(rows[0].trackingDate.toISOString()).toBe(
      `${yesterday().toISOString().slice(0, 10)}T00:00:00.000Z`
    )
  })

  it('updates the existing row in place when the data changes', async () => {
    const before = await prisma.churchDashboardMetric.findFirst({ where: { churchId: churchB } })
    await analytics.rollupChurchDay(churchB, yesterday())
    const first = await prisma.churchDashboardMetric.findFirstOrThrow({
      where: { churchId: churchB },
    })
    expect(before === null || before.metricId === first.metricId).toBe(true)
    expect(first.preMaritalSessionsCount).toBe(13)

    const extra = await makeUser('b-late')
    await join(churchB, extra.id)
    await progressed(visible, extra.subjectId, 2)
    await analytics.rollupChurchDay(churchB, yesterday())

    const rows = await prisma.churchDashboardMetric.findMany({ where: { churchId: churchB } })
    expect(rows).toHaveLength(1)
    expect(rows[0].metricId).toBe(first.metricId)
    expect(rows[0]).toMatchObject({ activeUsersCount: 26, preMaritalSessionsCount: 14 })
  })

  it('does not count someone who joined after the day measured', async () => {
    const churchD = await makeChurch('d')
    const u = await makeUser('d-new')
    await prisma.churchMembership.create({
      data: { churchId: churchD.id, userId: u.id, status: 'ACTIVE', acceptedAt: new Date() },
    })
    await progressed(visible, u.subjectId, 0)
    await analytics.rollupChurchDay(churchD.id, new Date(Date.now() - 2 * DAY))
    const row = await prisma.churchDashboardMetric.findFirstOrThrow({
      where: { churchId: churchD.id },
    })
    expect(row).toMatchObject({ activeUsersCount: 0, preMaritalSessionsCount: 0 })
  })
})

describe('the cron route', () => {
  const OLD = process.env.CRON_SECRET
  afterEach(() => {
    if (OLD === undefined) delete process.env.CRON_SECRET
    else process.env.CRON_SECRET = OLD
  })

  const call = (auth?: string) =>
    cronPost(
      new Request('http://localhost/api/cron/church-metrics', {
        method: 'POST',
        headers: auth ? { authorization: auth } : {},
      })
    )

  it('refuses without the secret, with a wrong one, and when none is configured', async () => {
    process.env.CRON_SECRET = 'church-metrics-test-secret'
    const before = await prisma.churchDashboardMetric.count()
    expect((await call()).status).toBe(401)
    expect((await call('Bearer wrong')).status).toBe(401)
    expect((await call('church-metrics-test-secret')).status).toBe(401)

    delete process.env.CRON_SECRET
    expect((await call('Bearer ')).status).toBe(401)
    expect((await call('Bearer undefined')).status).toBe(401)
    expect(await prisma.churchDashboardMetric.count()).toBe(before)
  })

  it('rolls up yesterday for every active church, twice without duplicating', async () => {
    process.env.CRON_SECRET = 'church-metrics-test-secret'
    const first = await call('Bearer church-metrics-test-secret')
    expect(first.status).toBe(200)
    const body = await first.json()
    const activeChurches = await prisma.church.count({ where: { isActive: true } })
    expect(body).toEqual({
      trackingDate: new Date(Date.now() - DAY).toISOString().slice(0, 10),
      churches: activeChurches,
      written: activeChurches,
      failed: 0,
    })
    const afterFirst = await prisma.churchDashboardMetric.count()

    const second = await call('Bearer church-metrics-test-secret')
    expect(second.status).toBe(200)
    expect(await prisma.churchDashboardMetric.count()).toBe(afterFirst)
    expect(JSON.stringify(body)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/)
  })
})

export {}

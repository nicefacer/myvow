/**
 * @jest-environment node
 */

/**
 * Routes that used to fall back to a hardcoded user id.
 *
 * /api/chatrestore/plan, /plan/[dayId] and /profile acted as the literal id
 * 'user123' when there was no session; /api/coach/mood, /journey/progress and
 * /couples/invite acted as 'dummy-user-id'. Each was an unauthenticated way in.
 * Here every one refuses a caller with no session before doing any work, and
 * acts only as the session's user whatever the body says.
 *
 * Against a real Postgres so "nothing was written" and "it was written for
 * the session's user" are read back from rows, not from a mock's call log.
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

let mockSession: { user: { email?: string; id?: string } } | null = null

jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => mockSession) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/firewall-events', () => ({ recordFirewallEvent: jest.fn() }))
jest.mock('@/lib/gamification', () => ({ recordPlanDayComplete: jest.fn(async () => undefined) }))
jest.mock('@/lib/email', () => ({ sendSpouseInviteEmail: jest.fn(async () => undefined) }))
// No model call in this suite. The generator is a spy so the test can say
// whose case profile a plan would have been generated for.
jest.mock('@/lib/covenant-plan', () => ({
  generatePlanForCase: jest.fn(async () => ({ created: true })),
  getActivePlanForCase: jest.fn(async () => null),
}))

/* eslint-disable @typescript-eslint/no-var-requires */
const { prisma } = require('@/lib/prisma')
const { generatePlanForCase, getActivePlanForCase } = require('@/lib/covenant-plan')
const { sendSpouseInviteEmail } = require('@/lib/email')
const planRoute = require('@/app/api/chatrestore/plan/route')
const planDayRoute = require('@/app/api/chatrestore/plan/[dayId]/route')
const profileRoute = require('@/app/api/chatrestore/profile/route')
const moodRoute = require('@/app/api/coach/mood/route')
const progressRoute = require('@/app/api/coach/journey/progress/route')
const inviteRoute = require('@/app/api/coach/couples/invite/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const RUN = Date.now()
const userIds: string[] = []
const coachEmails: string[] = []

async function member(label: string, tier?: 'STANDER') {
  const email = `session-identity-${label}-${RUN}@test.invalid`
  const user = await prisma.user.create({
    data: { email, firstName: 'Fixture', lastName: 'Member' },
    select: { id: true, subjectId: true, email: true },
  })
  userIds.push(user.id)
  if (tier) await prisma.covenantSubscription.create({ data: { userId: user.id, tier } })
  return user
}

async function coach(label: string) {
  const email = `session-identity-coach-${label}-${RUN}@test.invalid`
  coachEmails.push(email)
  return prisma.coachUser.create({ data: { email }, select: { id: true, email: true, xp: true } })
}

const json = (body: unknown) =>
  new Request('http://localhost/x', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as any

beforeEach(() => {
  jest.clearAllMocks()
  mockSession = null
})

afterAll(async () => {
  await prisma.coachUser.deleteMany({ where: { email: { in: coachEmails } } })
  const profiles = await prisma.covenantCaseProfile.findMany({
    where: { userId: { in: userIds } },
    select: { id: true },
  })
  await prisma.restorationPlan.deleteMany({
    where: { caseProfileId: { in: profiles.map((p: { id: string }) => p.id) } },
  })
  await prisma.covenantCaseProfile.deleteMany({ where: { userId: { in: userIds } } })
  await prisma.covenantSubscription.deleteMany({ where: { userId: { in: userIds } } })
  await prisma.user.deleteMany({ where: { id: { in: userIds } } })
  await prisma.$disconnect()
})

describe('/api/chatrestore/plan', () => {
  it('refuses GET without a session and opens no case profile', async () => {
    const before = await prisma.covenantCaseProfile.count()
    const res = await planRoute.GET()
    expect(res.status).toBe(401)
    expect(getActivePlanForCase).not.toHaveBeenCalled()
    expect(await prisma.covenantCaseProfile.count()).toBe(before)
  })

  it('refuses POST without a session, whatever user id the body names', async () => {
    const victim = await member('plan-victim', 'STANDER')
    const res = await planRoute.POST(json({ force: true, userId: victim.id }))
    expect(res.status).toBe(401)
    expect(generatePlanForCase).not.toHaveBeenCalled()
    expect(await prisma.covenantCaseProfile.count({ where: { userId: victim.id } })).toBe(0)
  })

  it('does not act as the old literal fallback id when there is no session', async () => {
    const res = await planRoute.GET()
    expect(res.status).toBe(401)
    expect(await prisma.covenantCaseProfile.count({ where: { userId: 'user123' } })).toBe(0)
  })

  it('refuses a session that carries only an id, with no account behind an email', async () => {
    // The old code trusted session.user.id; identity is now the account the
    // session's email resolves to.
    const victim = await member('id-only', 'STANDER')
    mockSession = { user: { id: victim.id } }
    expect((await planRoute.GET()).status).toBe(401)
    expect((await planRoute.POST(json({}))).status).toBe(401)
    expect(generatePlanForCase).not.toHaveBeenCalled()
  })

  it('generates for the session user and ignores a user id in the body', async () => {
    const caller = await member('plan-caller', 'STANDER')
    const victim = await member('plan-other', 'STANDER')
    mockSession = { user: { email: caller.email } }

    const res = await planRoute.POST(json({ userId: victim.id, force: false }))
    expect(res.status).toBe(200)

    const callerProfile = await prisma.covenantCaseProfile.findUnique({
      where: { userId: caller.id },
    })
    expect(callerProfile).not.toBeNull()
    expect(generatePlanForCase).toHaveBeenCalledTimes(1)
    expect((generatePlanForCase as jest.Mock).mock.calls[0][0]).toBe(callerProfile.id)
    expect(await prisma.covenantCaseProfile.count({ where: { userId: victim.id } })).toBe(0)
  })
})

describe('/api/chatrestore/plan/[dayId] and /api/chatrestore/profile', () => {
  it('refuses a day update without a session and changes nothing', async () => {
    const owner = await member('day-owner')
    const profile = await prisma.covenantCaseProfile.create({
      data: { userId: owner.id, subjectId: owner.subjectId, assessmentData: {} },
    })
    const plan = await prisma.restorationPlan.create({
      data: {
        caseProfileId: profile.id,
        pathway: 'General Support',
        days: {
          create: [
            {
              dayNumber: 1,
              emotionalFocus: 'f',
              scripture: 's',
              scriptureReference: 'Psalm 46:10',
              actionItem: 'a',
              communicationAction: 'c',
              boundaryAction: 'b',
              prayer: 'p',
              reflectionPrompt: 'r',
              progressCheck: 'pc',
            },
          ],
        },
      },
      select: { days: { select: { id: true } } },
    })
    const dayId = plan.days[0].id

    const res = await planDayRoute.PATCH(json({ action: 'complete', reflection: 'x' }), {
      params: Promise.resolve({ dayId }),
    })
    expect(res.status).toBe(401)
    const day = await prisma.planDay.findUnique({ where: { id: dayId } })
    expect(day.completedAt).toBeNull()
    expect(day.userReflection).toBeNull()
  })

  it('refuses the profile without a session', async () => {
    const res = await profileRoute.GET()
    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.activePathway).toBeUndefined()
  })

  it("returns the session user's own pathway", async () => {
    const m = await member('profile-own')
    await prisma.covenantCaseProfile.create({
      data: { userId: m.id, subjectId: m.subjectId, activePathway: 'Rebuilding Trust', assessmentData: {} },
    })
    mockSession = { user: { email: m.email } }
    const body = await (await profileRoute.GET()).json()
    expect(body.activePathway).toBe('Rebuilding Trust')
  })
})

describe('/api/coach/mood', () => {
  it('refuses without a session and writes nothing', async () => {
    const before = await prisma.moodLog.count()
    const res = await moodRoute.POST(json({ mood: 'CALM', note: 'n' }))
    expect(res.status).toBe(401)
    expect(await prisma.moodLog.count()).toBe(before)
  })

  it('logs for the session profile only, ignoring a user id in the body', async () => {
    const c = await coach('mood')
    const other = await coach('mood-other')
    mockSession = { user: { email: c.email } }

    const res = await moodRoute.POST(json({ mood: 'CALM', note: 'n', userId: other.id }))
    expect(res.status).toBe(201)
    expect(await prisma.moodLog.count({ where: { userId: c.id } })).toBe(1)
    expect(await prisma.moodLog.count({ where: { userId: other.id } })).toBe(0)
    const after = await prisma.coachUser.findUnique({ where: { id: c.id } })
    expect(after.xp).toBe(c.xp + 10)
  })

  it('refuses a signed-in user with no coach profile rather than inventing one', async () => {
    const m = await member('no-coach')
    mockSession = { user: { email: m.email } }
    const res = await moodRoute.POST(json({ mood: 'CALM' }))
    expect(res.status).toBe(401)
  })
})

describe('/api/coach/journey/progress', () => {
  it('refuses without a session', async () => {
    const res = await progressRoute.POST(json({ moduleId: 'm1', xpEarned: 50 }))
    expect(res.status).toBe(401)
  })

  it('awards the fixed amount to the session profile, not what the body asks for', async () => {
    const c = await coach('progress')
    mockSession = { user: { email: c.email } }
    const res = await progressRoute.POST(json({ moduleId: 'm1', xpEarned: 1_000_000 }))
    expect(res.status).toBe(200)
    const after = await prisma.coachUser.findUnique({ where: { id: c.id } })
    expect(after.xp).toBe(c.xp + 50)
  })
})

describe('/api/coach/couples/invite', () => {
  it('refuses without a session and sends no email', async () => {
    const res = await inviteRoute.POST(json({ email: 'someone@test.invalid' }))
    expect(res.status).toBe(401)
    expect(sendSpouseInviteEmail).not.toHaveBeenCalled()
  })

  it('says plainly that invitations are unavailable and sends nothing, rather than a dead link', async () => {
    const c = await coach('invite')
    mockSession = { user: { email: c.email } }
    const res = await inviteRoute.POST(json({ email: 'someone@test.invalid' }))
    expect(res.status).toBe(501)
    expect((await res.json()).error).toMatch(/not available/)
    expect(sendSpouseInviteEmail).not.toHaveBeenCalled()
  })
})

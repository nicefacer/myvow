/**
 * @jest-environment node
 */

/**
 * Closed counseling cannot be read.
 *
 * The panic control and the safety lock close a member's conversations so
 * that whoever picks up her phone cannot see her counseling. Task 11 stopped
 * the server generating on a closed thread; this suite pins the read side:
 * no route and no page loader hands back a closed member's messages, titles
 * or plan, and nothing a non-owner receives says whether a thread is closed.
 *
 * Against a real Postgres, because every guard here is a where clause over
 * the status enum; a mocked prisma could not say whether it matches the rows
 * suspendConversations and lockConversationForSafety actually write.
 *
 * DATABASE_URL is repointed at myvow_test before anything that imports
 * @/lib/prisma is required, because the client is built once at import time.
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

let mockSession: { user: { email: string; id?: string } } | null = null

jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => mockSession) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('@/lib/firewall-events', () => ({ recordFirewallEvent: jest.fn() }))
jest.mock('@/lib/consent', () => ({ hasActivePlatformConsent: jest.fn(async () => true) }))
jest.mock('next/navigation', () => ({
  redirect: jest.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`)
  }),
  useRouter: jest.fn(),
}))
// Generation is the chat route's concern; here only reads matter. The real
// getActivePlanForCase is kept so the plan body is what the database holds.
jest.mock('@/lib/covenant-plan', () => ({
  ...jest.requireActual('@/lib/covenant-plan'),
  generatePlanForCase: jest.fn(async () => ({ created: true })),
}))

/* eslint-disable @typescript-eslint/no-var-requires */
const { prisma } = require('@/lib/prisma')
const { recordFirewallEvent } = require('@/lib/firewall-events')
const conversationsRoute = require('@/app/api/chatrestore/conversations/route')
const conversationRoute = require('@/app/api/chatrestore/conversations/[id]/route')
const planRoute = require('@/app/api/chatrestore/plan/route')
const planDayRoute = require('@/app/api/chatrestore/plan/[dayId]/route')
const profileRoute = require('@/app/api/chatrestore/profile/route')
const { resumeConversation } = require('@/lib/conversation-resume')
const { lockConversationForSafety, suspendConversations, unlockConversations } = require('@/lib/panic')
const ChatPage = require('@/app/(main)/chatrestore/chat/page').default
const WorkspacePage = require('@/app/ai/app/page').default
/* eslint-enable @typescript-eslint/no-var-requires */

const RUN = Date.now()

// Distinctive strings, so "no content leaked" is a substring check that would
// catch any of them in any body.
const TITLE = `he reads my phone ${RUN}`
const SIBLING_TITLE = `sibling: where can I stay ${RUN}`
const USER_TURN = `I am planning to leave on friday ${RUN}`
const ASSISTANT_TURN = `a safe plan for friday ${RUN}`
const PATHWAY = 'Rebuilding Trust'
const PLAN_ACTION = `hide the spare key at the neighbour ${RUN}`
const REFLECTION = `he found the key last time ${RUN}`

const SECRETS = [TITLE, SIBLING_TITLE, USER_TURN, ASSISTANT_TURN, PLAN_ACTION, REFLECTION, PATHWAY]

const userIds: string[] = []

interface Member {
  id: string
  subjectId: string
  email: string
}

async function member(label: string): Promise<Member> {
  const email = `closed-read-${label}-${RUN}@test.invalid`
  const user = await prisma.user.create({
    data: { email, firstName: 'Fixture', lastName: 'Member' },
    select: { id: true, subjectId: true, email: true },
  })
  userIds.push(user.id)
  return user
}

/** A thread with one exchange, stored as plaintext (the dual-read path). */
async function thread(userId: string, title = TITLE): Promise<string> {
  const conversation = await prisma.aiConversation.create({
    data: {
      userId,
      title,
      messages: {
        create: [
          { role: 'user', content: USER_TURN },
          { role: 'assistant', content: ASSISTANT_TURN },
        ],
      },
    },
    select: { id: true },
  })
  return conversation.id
}

/** A case profile with an active plan whose one day carries a reflection. */
async function planFor(userId: string, subjectId: string): Promise<string> {
  const profile = await prisma.covenantCaseProfile.create({
    data: { userId, subjectId, activePathway: PATHWAY, assessmentData: {} },
    select: { id: true },
  })
  const plan = await prisma.restorationPlan.create({
    data: {
      caseProfileId: profile.id,
      pathway: PATHWAY,
      days: {
        create: [
          {
            dayNumber: 1,
            emotionalFocus: 'focus',
            scripture: 'verse',
            scriptureReference: 'Psalm 46:10',
            actionItem: PLAN_ACTION,
            communicationAction: 'c',
            boundaryAction: 'b',
            prayer: 'p',
            reflectionPrompt: 'r',
            progressCheck: 'pc',
            userReflection: REFLECTION,
          },
        ],
      },
    },
    select: { days: { select: { id: true } } },
  })
  return plan.days[0].id
}

function as(email: string | null) {
  mockSession = email ? { user: { email } } : null
}

interface Result {
  status: number
  text: string
  body: any
}

async function read(res: Response): Promise<Result> {
  const text = await res.text()
  let body: any = null
  try {
    body = JSON.parse(text)
  } catch {
    body = null
  }
  return { status: res.status, text, body }
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const dayCtx = (dayId: string) => ({ params: Promise.resolve({ dayId }) })
const req = (url: string, init?: RequestInit) => new Request(`http://localhost${url}`, init) as any

async function getThread(email: string | null, id: string) {
  as(email)
  return read(await conversationRoute.GET(req(`/api/chatrestore/conversations/${id}`), ctx(id)))
}

async function patchThread(email: string, id: string, body: unknown) {
  as(email)
  return read(
    await conversationRoute.PATCH(
      req(`/api/chatrestore/conversations/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      ctx(id)
    )
  )
}

async function deleteThread(email: string, id: string) {
  as(email)
  return read(
    await conversationRoute.DELETE(
      req(`/api/chatrestore/conversations/${id}`, { method: 'DELETE' }),
      ctx(id)
    )
  )
}

async function listThreads(email: string | null) {
  as(email)
  return read(await conversationsRoute.GET())
}

/** The one refusal every closed read must produce. */
function expectClosed(result: Result) {
  expect(result.status).toBe(423)
  expect(result.body).toEqual({
    error: 'Your conversations are paused. Unlock them with your passkey to continue.',
    code: 'CONVERSATION_CLOSED',
  })
  expectNoSecrets(result)
}

function expectNoSecrets(result: { text: string }) {
  for (const secret of SECRETS) expect(result.text).not.toContain(secret)
}

beforeEach(() => {
  jest.clearAllMocks()
  mockSession = null
})

afterAll(async () => {
  const profiles = await prisma.covenantCaseProfile.findMany({
    where: { userId: { in: userIds } },
    select: { id: true },
  })
  // Plans and days cascade from the profile; the profile does not cascade
  // from the user, so it goes first.
  await prisma.restorationPlan.deleteMany({
    where: { caseProfileId: { in: profiles.map((p: { id: string }) => p.id) } },
  })
  await prisma.covenantCaseProfile.deleteMany({ where: { userId: { in: userIds } } })
  await prisma.user.deleteMany({ where: { id: { in: userIds } } })
  await prisma.$disconnect()
})

describe('GET /api/chatrestore/conversations/[id]', () => {
  it('returns the history of an active thread (the fixture really holds the secrets)', async () => {
    const m = await member('active')
    const id = await thread(m.id)
    const result = await getThread(m.email, id)
    expect(result.status).toBe(200)
    expect(result.text).toContain(TITLE)
    expect(result.text).toContain(USER_TURN)
    expect(result.text).toContain(ASSISTANT_TURN)
  })

  it('refuses a thread locked for safety, with no title and no messages', async () => {
    const m = await member('locked')
    const id = await thread(m.id)
    await lockConversationForSafety(m.id, id)
    expectClosed(await getThread(m.email, id))
  })

  it('refuses a thread the member suspended with the panic control', async () => {
    const m = await member('suspended')
    const id = await thread(m.id)
    await suspendConversations(m.id, id)
    expectClosed(await getThread(m.email, id))
  })

  it('answers a lock and a panic with byte-identical bodies', async () => {
    const a = await member('same-a')
    const aId = await thread(a.id)
    await suspendConversations(a.id, aId)
    const b = await member('same-b')
    const bId = await thread(b.id)
    await lockConversationForSafety(b.id, bId)

    const suspended = await getThread(a.email, aId)
    const locked = await getThread(b.email, bId)
    expect(suspended.status).toBe(locked.status)
    expect(suspended.text).toBe(locked.text)
  })

  it('refuses an active sibling while another thread is closed', async () => {
    // The panic on the chat screen names only the thread on screen; the
    // member's other threads say just as much.
    const m = await member('sibling')
    const closed = await thread(m.id)
    const sibling = await thread(m.id, SIBLING_TITLE)
    await suspendConversations(m.id, closed)
    expectClosed(await getThread(m.email, sibling))
  })

  it('gives a closed member the same answer for her own, a missing and a stranger id', async () => {
    const m = await member('probe')
    const own = await thread(m.id)
    await lockConversationForSafety(m.id, own)
    const stranger = await member('probe-stranger')
    const strangersThread = await thread(stranger.id)

    const results = await Promise.all([
      getThread(m.email, own),
      getThread(m.email, `missing-${RUN}`),
      getThread(m.email, strangersThread),
    ])
    for (const r of results) expectClosed(r)
    expect(new Set(results.map((r) => r.text)).size).toBe(1)
  })

  it("gives a non-owner the same response for another member's closed thread as for a missing one", async () => {
    const owner = await member('owner')
    const closedId = await thread(owner.id)
    await lockConversationForSafety(owner.id, closedId)
    const activeId = await thread(owner.id)
    const outsider = await member('outsider')

    const closed = await getThread(outsider.email, closedId)
    const missing = await getThread(outsider.email, `missing-${RUN}`)
    const active = await getThread(outsider.email, activeId)

    expect(closed.status).toBe(404)
    expect(closed.text).toBe(missing.text)
    expect(closed.status).toBe(missing.status)
    // And a closed thread looks the same to her as someone's open one.
    expect(closed.text).toBe(active.text)
    expectNoSecrets(closed)
  })

  it('records the refusal with the subject and the route, and no content or id', async () => {
    const m = await member('audit')
    const id = await thread(m.id)
    await lockConversationForSafety(m.id, id)
    await getThread(m.email, id)

    expect(recordFirewallEvent).toHaveBeenCalledTimes(1)
    const event = (recordFirewallEvent as jest.Mock).mock.calls[0][0]
    expect(event).toEqual({
      subjectId: m.subjectId,
      verdictKind: 'CONVERSATION_CLOSED',
      ruleId: 'read.locked_by_safety',
      route: 'GET /api/chatrestore/conversations/[id]',
    })
    expect(JSON.stringify(event)).not.toContain(id)
    expectNoSecrets({ text: JSON.stringify(event) })
  })

  it('returns the history again once the passkey unlock has reopened the threads', async () => {
    const m = await member('reopened')
    const id = await thread(m.id)
    await suspendConversations(m.id, undefined)
    expectClosed(await getThread(m.email, id))

    await unlockConversations(m.id)
    const result = await getThread(m.email, id)
    expect(result.status).toBe(200)
    expect(result.text).toContain(USER_TURN)
  })

  it('still requires a session', async () => {
    const m = await member('nosession')
    const id = await thread(m.id)
    const result = await getThread(null, id)
    expect(result.status).toBe(401)
    expectNoSecrets(result)
  })
})

describe('PATCH and DELETE on a closed thread', () => {
  it('will not read the title back through a pin', async () => {
    const m = await member('pin')
    const id = await thread(m.id)
    await lockConversationForSafety(m.id, id)
    const result = await patchThread(m.email, id, { pinned: true })
    expectClosed(result)
    const row = await prisma.aiConversation.findUnique({ where: { id }, select: { pinned: true } })
    expect(row.pinned).toBe(false)
  })

  it('will not let whoever holds the phone delete the history', async () => {
    const m = await member('delete')
    const id = await thread(m.id)
    await suspendConversations(m.id, id)
    expectClosed(await deleteThread(m.email, id))
    expect(await prisma.aiChatMessage.count({ where: { conversationId: id } })).toBe(2)
  })
})

describe('GET /api/chatrestore/conversations (the list)', () => {
  it('lists titles while counseling is open', async () => {
    const m = await member('list-open')
    await thread(m.id)
    const result = await listThreads(m.email)
    expect(result.status).toBe(200)
    expect(result.text).toContain(TITLE)
  })

  it('omits every title, closed and sibling alike, while any thread is closed', async () => {
    const m = await member('list-closed')
    const closed = await thread(m.id)
    await thread(m.id, SIBLING_TITLE)
    await lockConversationForSafety(m.id, closed)

    const result = await listThreads(m.email)
    expectClosed(result)
    // No ids either: nothing to probe with.
    expect(result.text).not.toContain(closed)
  })

  it('refuses to open a new thread while counseling is closed', async () => {
    const m = await member('create-closed')
    const id = await thread(m.id)
    await suspendConversations(m.id, id)
    as(m.email)
    const result = await read(
      await conversationsRoute.POST(
        req('/api/chatrestore/conversations', { method: 'POST', body: '{}' })
      )
    )
    expectClosed(result)
    expect(await prisma.aiConversation.count({ where: { userId: m.id } })).toBe(1)
  })
})

describe('resumeConversation', () => {
  it('returns nothing, and creates nothing, while counseling is closed', async () => {
    const m = await member('resume-closed')
    const id = await thread(m.id)
    await lockConversationForSafety(m.id, id)

    const resumed = await resumeConversation(m.id, 'MEMBER', 'PERSONAL_SUPPORT')
    expect(resumed).toEqual({ closed: true, id: null, messages: [] })
    expectNoSecrets({ text: JSON.stringify(resumed) })
    expect(await prisma.aiConversation.count({ where: { userId: m.id } })).toBe(1)
  })

  it('resumes the history of an open thread', async () => {
    const m = await member('resume-open')
    const id = await thread(m.id)
    const resumed = await resumeConversation(m.id, 'MEMBER', 'PERSONAL_SUPPORT')
    expect(resumed.closed).toBe(false)
    expect(resumed.id).toBe(id)
    expect(JSON.stringify(resumed)).toContain(USER_TURN)
  })
})

describe('page loaders', () => {
  it('the chat page opens a safety-locked member on the crisis screen with no history', async () => {
    const m = await member('chatpage')
    const id = await thread(m.id)
    await lockConversationForSafety(m.id, id)
    as(m.email)

    const element = await ChatPage()
    expect(element.props.locked).toBe(true)
    expect(element.props.conversationId).toBeUndefined()
    expect(element.props.initialMessages).toEqual([])
    expectNoSecrets({ text: JSON.stringify(element.props) })
  })

  it('the chat page still loads history for an open member', async () => {
    const m = await member('chatpage-open')
    await thread(m.id)
    as(m.email)
    const element = await ChatPage()
    expect(element.props.locked).toBe(false)
    expect(JSON.stringify(element.props)).toContain(USER_TURN)
  })

  it('the Workspace loader sends no thread titles while counseling is closed', async () => {
    const m = await member('workspace')
    const id = await thread(m.id)
    await thread(m.id, SIBLING_TITLE)
    await suspendConversations(m.id, id)
    as(m.email)

    const element = await WorkspacePage()
    expect(element.props.locked).toBe(true)
    expect(element.props.initialConversations).toEqual([])
    expectNoSecrets({ text: JSON.stringify(element.props) })
  })

  it('the Workspace loader lists titles for an open member', async () => {
    const m = await member('workspace-open')
    await thread(m.id)
    as(m.email)
    const element = await WorkspacePage()
    expect(element.props.locked).toBe(false)
    expect(JSON.stringify(element.props)).toContain(TITLE)
  })
})

describe('the restoration plan and profile while counseling is closed', () => {
  it('shows the plan while open (the fixture really holds the secrets)', async () => {
    const m = await member('plan-open')
    await planFor(m.id, m.subjectId)
    as(m.email)
    const result = await read(await planRoute.GET())
    expect(result.status).toBe(200)
    expect(result.text).toContain(PLAN_ACTION)
    expect(result.text).toContain(REFLECTION)
  })

  it('withholds the plan, the profile and a day update while closed', async () => {
    const m = await member('plan-closed')
    const dayId = await planFor(m.id, m.subjectId)
    const id = await thread(m.id)
    await lockConversationForSafety(m.id, id)
    as(m.email)

    expectClosed(await read(await planRoute.GET()))
    expectClosed(
      await read(
        await planRoute.POST(req('/api/chatrestore/plan', { method: 'POST', body: '{}' }))
      )
    )
    expectClosed(await read(await profileRoute.GET()))
    expectClosed(
      await read(
        await planDayRoute.PATCH(
          req(`/api/chatrestore/plan/${dayId}`, {
            method: 'PATCH',
            body: JSON.stringify({ action: 'complete' }),
          }),
          dayCtx(dayId)
        )
      )
    )
    const day = await prisma.planDay.findUnique({ where: { id: dayId } })
    expect(day.completedAt).toBeNull()
  })

  it("answers another member's plan day exactly as a missing one", async () => {
    const owner = await member('day-owner')
    const dayId = await planFor(owner.id, owner.subjectId)
    const outsider = await member('day-outsider')
    as(outsider.email)

    const patch = (id: string) =>
      planDayRoute.PATCH(
        req(`/api/chatrestore/plan/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ action: 'complete' }),
        }),
        dayCtx(id)
      )
    const theirs = await read(await patch(dayId))
    const missing = await read(await patch(`missing-${RUN}`))
    expect(theirs.status).toBe(404)
    expect(theirs.text).toBe(missing.text)
    const day = await prisma.planDay.findUnique({ where: { id: dayId } })
    expect(day.completedAt).toBeNull()
  })
})

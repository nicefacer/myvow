/**
 * @jest-environment node
 */

/**
 * The chat route refuses to generate on a closed conversation.
 *
 * Against a real Postgres, because the guard is a where clause over an enum
 * column: a mocked prisma would return whatever the test told it to and could
 * not say whether `status: { in: [...] }` actually matches the rows
 * lockConversationForSafety and suspendConversations write. Everything past
 * the database -- the model, the safety pipeline, retrieval, the scripture
 * verifier -- is mocked, so "the model was never called" is an assertion on a
 * spy rather than an inference from a missing network call.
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

let mockSession: { user: { email: string } } | null = null

jest.mock('next-auth', () => ({ getServerSession: jest.fn(async () => mockSession) }))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))

// The model. Every assertion that generation did or did not happen reads this.
// The route builds its model through @/lib/ai/together (Qwen on Together AI);
// mocking it here keeps the test off the network and off the key check.
jest.mock('ai', () => ({ generateObject: jest.fn() }))
jest.mock('@/lib/ai/together', () => ({
  restoreModel: jest.fn(() => 'qwen-test-handle'),
  RESTORE_70B: 'myvow-restore-70b',
}))

// Consent is its own suite's concern; here every caller has it.
jest.mock('@/lib/ai-gate', () => ({ chatGateStatus: jest.fn(async () => ({ ok: true })) }))
jest.mock('@/lib/chat-guard', () => ({
  guardChatRequest: jest.fn(async (input: { text: string }) => ({
    ok: true,
    text: input.text,
    degraded: false,
  })),
}))
jest.mock('@/lib/biblical', () => ({
  buildBiblicalContextBlock: jest.fn(async () => ({ prompt: '', source: {} })),
}))
jest.mock('@/lib/church/membership', () => ({ activeChurchIdsForSubject: jest.fn(async () => []) }))
jest.mock('@/lib/retrieval/pipeline', () => ({ retrieve: jest.fn(async () => ({ hits: [], reranked: false })) }))
jest.mock('@/lib/sermons/grounding', () => ({ buildSermonGrounding: jest.fn(() => null) }))
jest.mock('@/lib/sermons/ai', () => ({ sermonAiAdapter: { embed: jest.fn(async () => [[]]) } }))
jest.mock('@/lib/scripture/corpus', () => ({
  filterToCorpus: jest.fn(async () => []),
  lookupVerses: jest.fn(async () => new Map()),
}))
jest.mock('@/lib/scripture/turn', () => ({
  verifyAndSanitiseTurn: jest.fn(async ({ object }: { object: unknown }) => ({
    events: [],
    persisted: object,
    violations: [],
  })),
}))
jest.mock('@/lib/covenant-plan', () => ({ maybeAutoGeneratePlan: jest.fn(async () => undefined) }))
jest.mock('@/lib/gamification', () => ({ recordChatExchange: jest.fn(async () => undefined) }))
jest.mock('@/lib/safety', () => ({ recordModelDetectedCrisis: jest.fn(async () => undefined) }))
jest.mock('@/lib/firewall-events', () => ({ recordFirewallEvent: jest.fn() }))

/* eslint-disable @typescript-eslint/no-var-requires */
const { prisma } = require('@/lib/prisma')
const { generateObject } = require('ai')
const { recordFirewallEvent } = require('@/lib/firewall-events')
const { POST } = require('@/app/api/chatrestore/chat/route')
const { lockConversationForSafety, suspendConversations, unlockConversations } = require('@/lib/panic')
const { shouldLockForCrisis } = require('@/lib/crisis-lock')
const { LOCKED_STATUSES } = require('@/lib/reentry')
const { CLOSED_STATUSES } = require('@/lib/closed-conversation')
/* eslint-enable @typescript-eslint/no-var-requires */

const RUN = Date.now()

// Distinctive strings, so "the refusal carries no content" is a substring
// check that would catch any of them leaking.
const THREAD_TITLE = `he reads my phone ${RUN}`
const EARLIER_TURN = `earlier: I am planning to leave on friday ${RUN}`
const LATEST_TURN = `latest: where can I stay tonight ${RUN}`

const MODEL_TURN = {
  acknowledgement: 'generated answer',
  situation_summary: 's',
  confirmed_facts: [],
  important_unknowns: [],
  emotional_state: 'steady',
  risk_level: 'low',
  immediate_grounding_action: 'breathe',
  next_steps: [],
  avoid_actions: [],
  biblical_principle: '',
  scripture_references: [],
  scripture_explanation: '',
  practical_assignment: '',
  personalised_prayer: '',
  recommended_pathway: '',
  follow_up_questions: [],
  human_escalation: { required: false, category: null, reason: null },
  extracted_facts: null,
  upgrade_required: null,
  recommend_counselors: null,
}

const userIds: string[] = []

async function member(label: string): Promise<{ id: string; subjectId: string; email: string }> {
  const email = `closed-guard-${label}-${RUN}@test.invalid`
  const user = await prisma.user.create({
    data: { email, firstName: 'Fixture', lastName: 'Member' },
    select: { id: true, subjectId: true, email: true },
  })
  userIds.push(user.id)
  return user
}

async function thread(userId: string): Promise<string> {
  const conversation = await prisma.aiConversation.create({
    data: { userId, title: THREAD_TITLE },
    select: { id: true },
  })
  return conversation.id
}

async function send(email: string, conversationId?: string) {
  mockSession = { user: { email } }
  const res = await POST(
    new Request('http://localhost/api/chatrestore/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          { role: 'user', content: EARLIER_TURN },
          { role: 'assistant', content: 'an earlier reply' },
          { role: 'user', content: LATEST_TURN },
        ],
        conversationId,
      }),
    })
  )
  const text = await res.text()
  return { status: res.status as number, text, body: JSON.parse(text) }
}

async function storedMessages(conversationId: string): Promise<number> {
  return prisma.aiChatMessage.count({ where: { conversationId } })
}

async function quotaRow(userId: string) {
  return prisma.covenantSubscription.findUnique({ where: { userId } })
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(generateObject as jest.Mock).mockResolvedValue({ object: { ...MODEL_TURN } })
})

afterAll(async () => {
  await prisma.covenantSubscription.deleteMany({ where: { userId: { in: userIds } } })
  // Conversations and their messages cascade from the user.
  await prisma.user.deleteMany({ where: { id: { in: userIds } } })
  await prisma.$disconnect()
})

/** The refusal every closed case must produce, whatever closed it. */
function expectRefusal(result: { status: number; text: string; body: any }) {
  expect(generateObject).not.toHaveBeenCalled()
  // 200 and the structured shape: the only path on which both clients raise
  // the crisis screen. A 4xx would render as a broken chat.
  expect(result.status).toBe(200)
  expect(shouldLockForCrisis(result.body)).toBe(true)
  // Both clients render the lock only for a non-null reason.
  expect(result.body.human_escalation.reason).not.toBeNull()
  expect(result.text).not.toContain(THREAD_TITLE)
  expect(result.text).not.toContain(EARLIER_TURN)
  expect(result.text).not.toContain(LATEST_TURN)
  expect(result.text).not.toContain('an earlier reply')
  // Nothing that grades or explains the member.
  expect(result.body.risk_level).toBeUndefined()
  expect(result.body.human_escalation.reason).toBe('')
}

function expectAudited(subjectId: string, ruleId: string) {
  expect(recordFirewallEvent).toHaveBeenCalledTimes(1)
  const event = (recordFirewallEvent as jest.Mock).mock.calls[0][0]
  expect(event).toEqual({
    subjectId,
    verdictKind: 'CONVERSATION_CLOSED',
    ruleId,
    route: 'chatrestore/chat',
  })
  // Keyed on the subject, never the account id, and no text of any kind.
  expect(JSON.stringify(event)).not.toContain(LATEST_TURN)
  expect(JSON.stringify(event)).not.toContain(THREAD_TITLE)
}

describe('a thread locked for safety', () => {
  it('is never sent to the model, stores nothing, and shows the crisis screen', async () => {
    const user = await member('locked')
    const id = await thread(user.id)
    await lockConversationForSafety(user.id, id)

    const result = await send(user.email, id)

    expectRefusal(result)
    expectAudited(user.subjectId, 'locked_by_safety.this_thread')
    // Refused before the user turn is written or the quota is spent.
    expect(await storedMessages(id)).toBe(0)
    expect(await quotaRow(user.id)).toBeNull()
  })
})

describe('a thread the member suspended with the panic control', () => {
  it('is never sent to the model and shows the same screen', async () => {
    const user = await member('suspended')
    const id = await thread(user.id)
    await suspendConversations(user.id, id)

    const result = await send(user.email, id)

    expectRefusal(result)
    expectAudited(user.subjectId, 'suspended_by_user.this_thread')
    expect(await storedMessages(id)).toBe(0)
  })

  it('returns a body identical to the safety-lock refusal', async () => {
    const a = await member('same-a')
    const aId = await thread(a.id)
    await suspendConversations(a.id, aId)
    const b = await member('same-b')
    const bId = await thread(b.id)
    await lockConversationForSafety(b.id, bId)

    // The person holding the phone must not learn which of the two it was.
    const suspended = await send(a.email, aId)
    const locked = await send(b.email, bId)
    expectRefusal(suspended)
    expectRefusal(locked)
    expect(suspended.text).toBe(locked.text)
  })
})

describe('an active thread', () => {
  it('is answered as before', async () => {
    const user = await member('active')
    const id = await thread(user.id)

    const result = await send(user.email, id)

    expect(generateObject).toHaveBeenCalledTimes(1)
    expect(result.status).toBe(200)
    expect(result.body.acknowledgement).toBe('generated answer')
    expect(recordFirewallEvent).not.toHaveBeenCalled()
    // The user turn and the assistant turn.
    expect(await storedMessages(id)).toBe(2)
  })

  it('is not blocked by another member closing their own thread', async () => {
    const other = await member('other-owner')
    const otherId = await thread(other.id)
    await lockConversationForSafety(other.id, otherId)

    const user = await member('unaffected')
    const id = await thread(user.id)
    await send(user.email, id)

    expect(generateObject).toHaveBeenCalledTimes(1)
  })

  it("cannot be used to probe someone else's locked thread", async () => {
    const other = await member('probed')
    const otherId = await thread(other.id)
    await lockConversationForSafety(other.id, otherId)

    const user = await member('prober')
    await send(user.email, otherId)

    // Not refused as "closed": the thread is not the caller's, so it is
    // treated as no thread at all, exactly as before this guard existed.
    expect(recordFirewallEvent).not.toHaveBeenCalled()
    expect(generateObject).toHaveBeenCalledTimes(1)
    expect(await storedMessages(otherId)).toBe(0)
  })
})

describe('a thread reopened through the code unlock', () => {
  it('is answered again after unlockConversations', async () => {
    const user = await member('unlocked')
    const id = await thread(user.id)
    await lockConversationForSafety(user.id, id)
    expectRefusal(await send(user.email, id))

    jest.clearAllMocks()
    ;(generateObject as jest.Mock).mockResolvedValue({ object: { ...MODEL_TURN } })
    await unlockConversations(user.id)

    const result = await send(user.email, id)
    expect(generateObject).toHaveBeenCalledTimes(1)
    expect(result.body.acknowledgement).toBe('generated answer')
  })

  it('reopens every thread a no-id panic closed, so nothing stays blocked', async () => {
    const user = await member('panic-all')
    const first = await thread(user.id)
    const second = await thread(user.id)
    await suspendConversations(user.id, undefined)
    expectRefusal(await send(user.email, first))

    jest.clearAllMocks()
    ;(generateObject as jest.Mock).mockResolvedValue({ object: { ...MODEL_TURN } })
    await unlockConversations(user.id)

    await send(user.email, second)
    expect(generateObject).toHaveBeenCalledTimes(1)
  })
})

describe('while any of the member\'s threads is closed', () => {
  it('refuses a request with no thread id', async () => {
    const user = await member('new-thread')
    const id = await thread(user.id)
    await suspendConversations(user.id, id)

    const result = await send(user.email, undefined)

    expectRefusal(result)
    expectAudited(user.subjectId, 'suspended_by_user.other_thread')
    expect(await quotaRow(user.id)).toBeNull()
  })

  it('refuses a different, still-active thread', async () => {
    const user = await member('sibling')
    const locked = await thread(user.id)
    const fresh = await thread(user.id)
    await lockConversationForSafety(user.id, locked)

    const result = await send(user.email, fresh)

    expectRefusal(result)
    expectAudited(user.subjectId, 'locked_by_safety.other_thread')
    expect(await storedMessages(fresh)).toBe(0)
  })
})

describe('what "closed" means', () => {
  // The guard and the code gate must agree, or a member could be refused on
  // a thread the resume route will never reopen.
  it('is exactly the set the code re-entry gate reopens', () => {
    expect([...CLOSED_STATUSES].sort()).toEqual([...LOCKED_STATUSES].sort())
  })
})

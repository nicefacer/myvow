/**
 * @jest-environment node
 */

/**
 * The chat route grounds a member's answer through the retrieval pipeline.
 *
 * Unlike the closed-conversation suite this needs no database: everything the
 * route touches is mocked, so the assertions are on spies. What matters here
 * is where the grounding comes from (retrieve, never searchSermons), WHEN
 * retrieval runs (never ahead of the safety guard), and that the citation
 * allowlist and the sermon text the verifier labels echoes against hold
 * exactly the passages the model was shown.
 *
 * Plain ASCII only.
 */
export {}

jest.mock('next-auth', () => ({
  getServerSession: jest.fn(async () => ({ user: { email: 'member@test.invalid' } })),
}))
jest.mock('@/lib/auth', () => ({ authOptions: {} }))
jest.mock('ai', () => ({ generateObject: jest.fn() }))
jest.mock('@/lib/ai/together', () => ({
  restoreModel: jest.fn(() => 'qwen-test-handle'),
  RESTORE_70B: 'myvow-restore-70b',
}))
jest.mock('@/lib/ai-gate', () => ({ chatGateStatus: jest.fn(async () => ({ ok: true })) }))
jest.mock('@/lib/chat-guard', () => ({ guardChatRequest: jest.fn() }))
jest.mock('@/lib/biblical', () => ({
  buildBiblicalContextBlockForMessage: jest.fn(async () => ({
    prompt: '',
    source: { body: 'BIBLICAL-SOURCE' },
    retrieval: { method: 'keyword', reason: 'test' },
  })),
}))
jest.mock('@/lib/church/membership', () => ({ activeChurchIdsForSubject: jest.fn() }))
jest.mock('@/lib/knowledge/reach', () => ({ reachFor: jest.fn(async () => []) }))
jest.mock('@/lib/church/doctrinal-profile', () => ({
  doctrinalContextFor: jest.fn(async () => ({ guidance: '', tradition: null })),
}))
jest.mock('@/lib/theology/chat', () => ({ comparisonContextForChat: jest.fn(async () => '') }))
jest.mock('@/lib/retrieval/pipeline', () => ({ retrieve: jest.fn() }))
// The old path. Mocked so "never called" is an assertion on a spy.
jest.mock('@/lib/sermons/search', () => ({ searchSermons: jest.fn(async () => []) }))
jest.mock('@/lib/sermons/grounding', () => ({ buildSermonGrounding: jest.fn() }))
jest.mock('@/lib/sermons/ai', () => ({ sermonAiAdapter: { embed: jest.fn() } }))
jest.mock('@/lib/scripture/allowlist', () => ({ buildAllowlist: jest.fn(() => []) }))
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
jest.mock('@/lib/panic', () => ({ lockConversationForSafety: jest.fn(async () => undefined) }))
jest.mock('@/lib/plans', () => ({ getUserPlan: jest.fn(async () => 'FREE') }))
jest.mock('@/lib/chatrestore/volume', () => ({
  checkChatVolume: jest.fn(async () => ({ ok: true })),
  recordChatUsage: jest.fn(async () => undefined),
}))
jest.mock('@/lib/chatrestore/web-search', () => ({
  gatherWebContext: jest.fn(async () => ({ block: '', urls: [] })),
}))
jest.mock('@/lib/chatrestore/continuity', () => ({ previousConversationContext: jest.fn(async () => '') }))
jest.mock('@/lib/chatrestore/agreements', () => ({ recordAgreements: jest.fn(async () => []) }))
jest.mock('@/lib/weekly-check-in', () => ({ checkInPromptContext: jest.fn(async () => '') }))
jest.mock('@/lib/closed-conversation', () => ({
  findClosedConversation: jest.fn(async () => null),
  recordClosedConversationRefusal: jest.fn(),
  closedConversationTurn: jest.fn(() => ({})),
}))
jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findUnique: jest.fn(async () => ({ id: 'user-1', role: 'USER', subjectId: 'subject-1' })),
    },
    covenantSubscription: { upsert: jest.fn(async () => ({})) },
  },
}))
jest.mock('@/lib/db-elevated', () => ({
  prismaElevated: {
    covenantCaseProfile: { findUnique: jest.fn(async () => null), update: jest.fn() },
    aiConversation: { findFirst: jest.fn(async () => null), update: jest.fn() },
    aiChatMessage: { create: jest.fn() },
    knowledgeBaseArticle: { findFirst: jest.fn(async () => null) },
  },
}))

/* eslint-disable @typescript-eslint/no-var-requires */
const { generateObject } = require('ai')
const { guardChatRequest } = require('@/lib/chat-guard')
const { activeChurchIdsForSubject } = require('@/lib/church/membership')
const { retrieve } = require('@/lib/retrieval/pipeline')
const { searchSermons } = require('@/lib/sermons/search')
const { buildSermonGrounding } = require('@/lib/sermons/grounding')
const { sermonAiAdapter } = require('@/lib/sermons/ai')
const { buildAllowlist } = require('@/lib/scripture/allowlist')
const { verifyAndSanitiseTurn } = require('@/lib/scripture/turn')
const { lockConversationForSafety } = require('@/lib/panic')
const { NextResponse } = require('next/server')
const { POST } = require('@/app/api/chatrestore/chat/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const QUESTION = 'how do we begin to trust each other again'
const EMBEDDING = [0.1, 0.2, 0.3]

const HIT_A = {
  sermonId: 's1',
  sermonTitle: 'Mending What Broke',
  preacher: 'Pastor A',
  ordinal: 3,
  content: 'PASSAGE-ALPHA trust is rebuilt in small kept promises.',
  similarity: 0.9,
}
const HIT_B = {
  sermonId: 's2',
  sermonTitle: 'Slow Mercy',
  preacher: null,
  ordinal: 1,
  content: 'PASSAGE-BETA mercy moves slower than we want.',
  similarity: 0.8,
}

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

function send(text = QUESTION) {
  return POST(
    new Request('http://localhost/api/chatrestore/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: text }] }),
    })
  )
}

function order(fn: jest.Mock): number {
  return fn.mock.invocationCallOrder[0]
}

function systemPromptSent(): string {
  return (generateObject as jest.Mock).mock.calls[0][0].messages[0].content as string
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(generateObject as jest.Mock).mockResolvedValue({ object: { ...MODEL_TURN } })
  ;(guardChatRequest as jest.Mock).mockImplementation(async (input: { text: string }) => ({
    ok: true,
    text: input.text,
    degraded: false,
  }))
  ;(activeChurchIdsForSubject as jest.Mock).mockResolvedValue(['church-1', 'church-2'])
  ;(sermonAiAdapter.embed as jest.Mock).mockResolvedValue([EMBEDDING])
  ;(retrieve as jest.Mock).mockResolvedValue({ hits: [HIT_A, HIT_B], reranked: true })
  ;(buildSermonGrounding as jest.Mock).mockImplementation((hits: Array<{ content: string }>) =>
    hits.length ? `GROUNDING[${hits.map((h) => h.content).join('|')}]` : null
  )
})

describe('sermon grounding through the pipeline', () => {
  it('grounds a member answer from the pipeline, not from searchSermons directly', async () => {
    const res = await send()
    expect(res.status).toBe(200)

    // The pipeline got the member's question text, the embedding, and the
    // FIRST church only, never the others.
    expect(retrieve).toHaveBeenCalledTimes(1)
    expect(retrieve).toHaveBeenCalledWith({
      query: QUESTION,
      churchId: 'church-1',
      queryEmbedding: EMBEDDING,
    })
    // The old path is not reached at all.
    expect(searchSermons).not.toHaveBeenCalled()

    // The unwrapped hits array, not the result envelope, reaches grounding.
    expect(buildSermonGrounding).toHaveBeenCalledTimes(1)
    expect(buildSermonGrounding).toHaveBeenCalledWith([HIT_A, HIT_B])

    // And what grounding built is what the model was shown.
    expect(systemPromptSent()).toContain(
      'GROUNDING[PASSAGE-ALPHA trust is rebuilt in small kept promises.|PASSAGE-BETA'
    )
  })

  it('REGRESSION: retrieval still runs after the safety guard, so a crisis message is never answered from a sermon', async () => {
    ;(guardChatRequest as jest.Mock).mockImplementation(async () => ({
      ok: false,
      crisis: true,
      response: NextResponse.json({ human_escalation: { required: true } }),
    }))

    const res = await send('I want to end it all')

    // Not merely "a crisis response came back": nothing retrieval-shaped ran.
    expect(guardChatRequest).toHaveBeenCalledTimes(1)
    expect(lockConversationForSafety).toHaveBeenCalledTimes(1)
    expect(activeChurchIdsForSubject).not.toHaveBeenCalled()
    expect(sermonAiAdapter.embed).not.toHaveBeenCalled()
    expect(retrieve).not.toHaveBeenCalled()
    expect(searchSermons).not.toHaveBeenCalled()
    expect(buildSermonGrounding).not.toHaveBeenCalled()
    expect(generateObject).not.toHaveBeenCalled()
    expect((await res.json()).human_escalation.required).toBe(true)
  })

  it('REGRESSION: on a passing turn the guard is called strictly before embedding and retrieval', async () => {
    await send()

    expect(order(guardChatRequest)).toBeLessThan(order(sermonAiAdapter.embed))
    expect(order(sermonAiAdapter.embed)).toBeLessThan(order(retrieve))
    expect(order(retrieve)).toBeLessThan(order(generateObject))
  })

  it('answers without sermon grounding when the pipeline yields nothing', async () => {
    ;(retrieve as jest.Mock).mockResolvedValue({ hits: [], reranked: false })

    const res = await send()
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.acknowledgement).toBe('generated answer')
    expect(retrieve).toHaveBeenCalledTimes(1)
    expect(buildSermonGrounding).toHaveBeenCalledWith([])
    expect(systemPromptSent()).not.toContain('PASSAGE-')
    expect(systemPromptSent()).not.toContain('GROUNDING[')
    // Nothing from the sermon side seeds the allowlist or the verifier.
    const sources = (buildAllowlist as jest.Mock).mock.calls[0][0] as Array<{ body?: string }>
    expect(sources).toEqual([{ body: 'BIBLICAL-SOURCE' }])
    expect((verifyAndSanitiseTurn as jest.Mock).mock.calls[0][0].sermonText).toBe('')
  })

  it('still answers when the pipeline throws, because grounding is only an enhancement', async () => {
    ;(retrieve as jest.Mock).mockRejectedValue(new Error('reranker down'))
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)

    const res = await send()
    const body = await res.json()
    const logged = errSpy.mock.calls.flat().map(String).join(' ')
    errSpy.mockRestore()

    expect(res.status).toBe(200)
    expect(body.acknowledgement).toBe('generated answer')
    expect(generateObject).toHaveBeenCalledTimes(1)
    expect(buildSermonGrounding).not.toHaveBeenCalled()
    // The failure was logged (so the spy proves something), and the log
    // carries the failure class only: no member words, no passage text.
    expect(logged).toContain('church grounding unavailable')
    expect(logged).not.toContain(QUESTION)
    expect(logged).not.toContain('PASSAGE-')
  })

  describe.each([
    [true, 'reranked=true', 'reranked=false'],
    [false, 'reranked=false', 'reranked=true'],
  ])('records whether the reranking stage ran (reranked %s)', (reranked, present, absent) => {
    it('logs one line with the flag and the hit count, and nothing of the member or the passages', async () => {
      ;(retrieve as jest.Mock).mockResolvedValue({ hits: [HIT_A, HIT_B], reranked })
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined)
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)

      const res = await send()
      const lines = [logSpy, warnSpy, errSpy].flatMap((spy) => spy.mock.calls.map((c) => c.map(String).join(' ')))
      logSpy.mockRestore()
      warnSpy.mockRestore()
      errSpy.mockRestore()

      expect(res.status).toBe(200)
      // Presence first, so a path that logged nothing cannot pass the absences.
      const marked = lines.filter((l) => l.includes('[chat] retrieval'))
      expect(marked).toHaveLength(1)
      expect(marked[0]).toContain(present)
      expect(marked[0]).not.toContain(absent)
      expect(marked[0]).toContain('hits=2')
      const all = lines.join(' ')
      expect(all).not.toContain(QUESTION)
      expect(all).not.toContain('PASSAGE-')
      expect(all).not.toContain(HIT_A.sermonTitle)
      expect(all).not.toContain(HIT_B.sermonTitle)
    })
  })

  it('still answers when embedding fails, so the whole grounding block is guarded, not one call in it', async () => {
    ;(sermonAiAdapter.embed as jest.Mock).mockRejectedValue(new Error('embedding provider down'))
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)

    const res = await send()
    const body = await res.json()
    const logged = errSpy.mock.calls.flat().map(String).join(' ')
    errSpy.mockRestore()

    expect(res.status).toBe(200)
    expect(body.acknowledgement).toBe('generated answer')
    expect(generateObject).toHaveBeenCalledTimes(1)
    expect(retrieve).not.toHaveBeenCalled()
    expect(logged).toContain('church grounding unavailable')
    expect(logged).not.toContain(QUESTION)
  })

  it('pushes exactly the passages the model was shown onto the citation allowlist', async () => {
    await send()

    const sources = (buildAllowlist as jest.Mock).mock.calls[0][0] as Array<{ body?: string }>
    // The biblical block first, then one entry per retrieved hit, in order,
    // and nothing else: no titles, no extra candidates, no duplicates.
    expect(sources).toEqual([
      { body: 'BIBLICAL-SOURCE' },
      { body: HIT_A.content },
      { body: HIT_B.content },
    ])

    // The verifier labels echoes against the same text, joined as before.
    expect((verifyAndSanitiseTurn as jest.Mock).mock.calls[0][0].sermonText).toBe(
      `${HIT_A.content}\n${HIT_B.content}`
    )

    // Every pushed passage was visible to the model.
    for (const s of sources.slice(1)) expect(systemPromptSent()).toContain(s.body)
  })
})

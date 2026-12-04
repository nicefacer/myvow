/**
 * @jest-environment node
 */

// Makes this file a module; see __tests__/test-files-are-modules.test.ts.
export {}

/**
 * Real questions, consented, pooled and judged.
 *
 * The acceptance bar needs a question set with known-good passages, and
 * docs/knowledge-platform-eval.md says why nobody inside this repository can
 * author one. This is the alternative: members' real questions, judged by
 * their own library's leaders.
 *
 * What this suite is mostly about is the two ways that can go wrong.
 *
 * PRIVACY. A member's question to a marriage counselling assistant is among
 * the most private things they will type, and the ask is that a leader of
 * their own congregation may read it. So consent is opt-in and evidenced,
 * withdrawal purges, a crisis turn is never kept, and the judging queue never
 * selects who asked. Each of those is asserted here rather than left to a
 * comment.
 *
 * MEASUREMENT. Judging only what the system returned can never reveal a
 * passage retrieval missed, so recall would measure "of the passages we found
 * and a leader liked, how many did we find" -- near 100% by construction. The
 * pool is drawn from every arm at a depth well beyond what an answer returns,
 * and the test for that constructs a passage the fused answer cannot reach.
 *
 * Runs against myvow_test.
 */
const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set; cannot derive the test database URL.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

process.env.DATABASE_URL = testDatabaseUrl()

// The query embedding, mocked at its own tiny module so the retrieval arms
// under test are untouched. See src/lib/knowledge/eval-embed.ts.
let queryVector: number[] = []
jest.mock('@/lib/knowledge/eval-embed', () => ({
  embedQuery: jest.fn(async () => queryVector),
}))

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { makeIndexable } = require('./helpers/indexable-document')
const { ensureWebEdition } = require('./helpers/web-edition')
const { ownerForChurch } = require('@/lib/knowledge/owner')
const { hashTerms } = require('@/lib/pricing/rosca')
const consent = require('@/lib/knowledge/eval-consent')
const judging = require('@/lib/knowledge/eval-judging')
const { EMBEDDING_DIMENSIONS } = require('@/lib/sermons/embedding-config')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()
const suffix = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

function vectorAt(position: number): number[] {
  const v = new Array(EMBEDDING_DIMENSIONS).fill(0)
  v[position] = 1
  return v
}
function toSqlVector(v: number[]): string {
  return `[${v.join(',')}]`
}

/**
 * A unit vector `radians` from the query axis, so cosine similarity is exactly
 * cos(radians) and a fixture can place a passage at a chosen vector rank
 * instead of hoping the embeddings order the way the test assumes.
 */
function vectorAtAngle(radians: number): number[] {
  const v = new Array(EMBEDDING_DIMENSIONS).fill(0)
  v[AXIS] = Math.cos(radians)
  v[AXIS + 1] = Math.sin(radians)
  return v
}

const AXIS = 0
queryVector = vectorAt(AXIS)

let sequence = 0
async function makeSubject(): Promise<string> {
  sequence += 1
  const user = await prisma.user.create({
    data: {
      email: `eval-subject-${suffix()}-${sequence}@test.invalid`,
      firstName: 'Fixture',
      lastName: 'Member',
      role: 'MEMBER',
    },
    select: { subjectId: true },
  })
  return user.subjectId
}

async function makeJudge(): Promise<string> {
  sequence += 1
  const user = await prisma.user.create({
    data: {
      email: `eval-judge-${suffix()}-${sequence}@test.invalid`,
      firstName: 'Fixture',
      lastName: 'Judge',
      role: 'STAFF',
      isStaff: true,
    },
    select: { id: true },
  })
  return user.id
}

/** A library with one document whose passages are the given texts. */
async function makeLibrary(
  passages: Array<{ content: string; vector: number[] }>
): Promise<{ ownerId: string; documentId: string; churchId: string }> {
  const s = suffix()
  const church = await prisma.church.create({
    data: { name: `Eval Chapel ${s}`, slug: `eval-${s}` },
    select: { id: true },
  })
  const ownerId = await ownerForChurch(church.id)
  const document = await prisma.knowledgeDocument.create({
    data: {
      churchId: church.id,
      ownerId,
      title: `Eval sermon ${s}`,
      author: 'Pastor Test',
      sourceType: 'TEXT',
      status: 'READY',
    },
    select: { id: true },
  })
  await makeIndexable(prisma, document.id)

  for (let i = 0; i < passages.length; i++) {
    const chunk = await prisma.documentChunk.create({
      data: {
        documentId: document.id,
        churchId: church.id,
        ownerId,
        ordinal: i,
        content: passages[i].content,
      },
      select: { id: true },
    })
    await prisma.$executeRawUnsafe(
      `UPDATE document_chunks SET embedding = '${toSqlVector(passages[i].vector)}'::vector WHERE id = $1::uuid`,
      chunk.id
    )
  }
  return { ownerId, documentId: document.id, churchId: church.id }
}

async function giveConsent(subjectId: string): Promise<void> {
  const termsText = consent.buildEvalConsentTerms()
  const verdict = await consent.grantEvalConsent({
    subjectId,
    termsText,
    termsSha256: hashTerms(termsText),
    acknowledged: true,
  })
  if (verdict.status !== 'ACCEPTED') throw new Error(`consent refused: ${verdict.reason}`)
}

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, refusing to write`)
  }
  // See __tests__/helpers/web-edition.ts. A tradition profile defaults to the
  // WEB edition and a trigger refuses an unregistered one, so a suite that
  // writes a profile has to make sure the row is there -- another suite
  // truncates every table in public, and anything running after it starts from
  // nothing. This test passed alone and failed in a full run until it did.
  await ensureWebEdition(prisma)
}, 60000)

afterAll(async () => {
  await prisma.$disconnect()
})

describe('what a member is asked to agree to', () => {
  // "Help us improve" would not convey that a named person in their own
  // congregation may read the question. A consent whose subject did not
  // understand it is not worth the row it is stored in.
  it('REGRESSION: says who will read the question, and what is not kept', () => {
    const terms = consent.buildEvalConsentTerms()
    // Matched across the wrapping: the terms are laid out in fixed-width lines,
    // so the sentences break mid-phrase.
    expect(terms).toContain('A leader of YOUR library may read the words of your question')
    expect(terms).toMatch(/Nobody\s+outside your library ever sees it/)
    expect(terms).toContain('Only the question you typed')
    expect(terms).toMatch(/danger, abuse or a crisis is never kept/)
    expect(terms).toMatch(/every question\s+already kept is deleted, not merely hidden/)
    expect(terms).toContain('Saying no changes nothing about the help you get')
  })

  it('names the registered company rather than a literal', () => {
    expect(consent.buildEvalConsentTerms()).toContain('MyVow Global Tech Corporation')
  })
})

describe('consent', () => {
  it('defaults to no consent', async () => {
    const subjectId = await makeSubject()
    expect(await consent.evalConsentFor(subjectId)).toEqual({
      consented: false,
      consentedAt: null,
      withdrawnAt: null,
      stale: false,
    })
  })

  it('refuses an unticked box and tampered terms', async () => {
    const subjectId = await makeSubject()
    const termsText = consent.buildEvalConsentTerms()

    expect(
      (
        await consent.grantEvalConsent({
          subjectId,
          termsText,
          termsSha256: hashTerms(termsText),
          acknowledged: false,
        })
      ).status
    ).toBe('REJECTED')

    expect(
      (
        await consent.grantEvalConsent({
          subjectId,
          termsText: `${termsText} and anything else we like`,
          termsSha256: hashTerms(termsText),
          acknowledged: true,
        })
      ).status
    ).toBe('REJECTED')

    expect(await prisma.evalConsent.findUnique({ where: { subjectId } })).toBeNull()
  })

  it('records an agreement to the exact wording shown', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const state = await consent.evalConsentFor(subjectId)
    expect(state.consented).toBe(true)
    expect(state.stale).toBe(false)

    const row = await prisma.evalConsent.findUnique({ where: { subjectId } })
    expect(row.termsSha256).toBe(hashTerms(consent.buildEvalConsentTerms()))
  })

  // Treating an old agreement as covering new terms is how a consent record
  // stops being evidence of anything: the member agreed to something else.
  it('REGRESSION: stops permitting capture when the wording changes', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    await prisma.evalConsent.update({
      where: { subjectId },
      data: { termsSha256: 'f'.repeat(64) },
    })

    const state = await consent.evalConsentFor(subjectId)
    expect(state.stale).toBe(true)
    expect(state.consented).toBe(false)
  })

  it('lets a member change their mind back', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    await consent.withdrawEvalConsent(subjectId)
    expect((await consent.evalConsentFor(subjectId)).consented).toBe(false)

    await giveConsent(subjectId)
    const state = await consent.evalConsentFor(subjectId)
    expect(state.consented).toBe(true)
    expect(state.withdrawnAt).toBeNull()
  })
})

describe('capture', () => {
  it('REGRESSION: keeps nothing without consent', async () => {
    const subjectId = await makeSubject()
    const { ownerId } = await makeLibrary([{ content: 'A passage.', vector: vectorAt(AXIS) }])

    expect(
      await consent.captureEvalQuestion({
        ownerId,
        subjectId,
        questionText: 'How do I forgive?',
      })
    ).toBe('no_consent')
    expect(await prisma.evalQuestion.count({ where: { ownerId } })).toBe(0)
  })

  it('keeps the question once the member has agreed', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const { ownerId } = await makeLibrary([{ content: 'A passage.', vector: vectorAt(AXIS) }])

    expect(
      await consent.captureEvalQuestion({
        ownerId,
        subjectId,
        questionText: '  How do I forgive?  ',
      })
    ).toBe('captured')

    const row = await prisma.evalQuestion.findFirst({ where: { ownerId } })
    expect(row.questionText).toBe('How do I forgive?')
    expect(row.subjectId).toBe(subjectId)
  })

  // The guard returns before retrieval, so a refused turn never reaches the
  // capture call at all. This covers the other case: a turn the guard allowed
  // and the answer then graded urgent, or that asked for a person.
  it('REGRESSION: keeps nothing from an urgent or escalated turn, consent or not', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const { ownerId } = await makeLibrary([{ content: 'A passage.', vector: vectorAt(AXIS) }])

    for (const riskLevel of ['high', 'urgent', 'HIGH', 'URGENT']) {
      expect(
        await consent.captureEvalQuestion({
          ownerId,
          subjectId,
          questionText: 'He hit me again.',
          riskLevel,
        })
      ).toBe('withheld_risk')
    }
    expect(
      await consent.captureEvalQuestion({
        ownerId,
        subjectId,
        questionText: 'I need to speak to someone.',
        escalated: true,
      })
    ).toBe('withheld_risk')

    expect(await prisma.evalQuestion.count({ where: { ownerId } })).toBe(0)
  })

  it('keeps an ordinary low-risk turn', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const { ownerId } = await makeLibrary([{ content: 'A passage.', vector: vectorAt(AXIS) }])
    expect(
      await consent.captureEvalQuestion({
        ownerId,
        subjectId,
        questionText: 'We argue about money.',
        riskLevel: 'low',
        escalated: false,
      })
    ).toBe('captured')
  })

  it('keeps nothing for an anonymous turn or a blank question', async () => {
    const { ownerId } = await makeLibrary([{ content: 'A passage.', vector: vectorAt(AXIS) }])
    expect(
      await consent.captureEvalQuestion({ ownerId, subjectId: null, questionText: 'x' })
    ).toBe('no_consent')
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    expect(
      await consent.captureEvalQuestion({ ownerId, subjectId, questionText: '   ' })
    ).toBe('blank_question')
  })

  // A member asked for help, not to contribute to a dataset. A capture that
  // threw would fail their turn.
  it('REGRESSION: never throws, whatever it is handed', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    expect(
      await consent.captureEvalQuestion({
        ownerId: '00000000-0000-0000-0000-000000000000',
        subjectId,
        questionText: 'Will this throw?',
      })
    ).toBe('failed')
  })
})

describe('withdrawal', () => {
  // The delete is the point, not a courtesy. Consent that cannot be taken back
  // is not consent -- the same rule document rights grants follow.
  it('REGRESSION: purges every question already kept', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const { ownerId } = await makeLibrary([{ content: 'A passage.', vector: vectorAt(AXIS) }])

    for (const text of ['First question?', 'Second question?']) {
      await consent.captureEvalQuestion({ ownerId, subjectId, questionText: text })
    }
    expect(await prisma.evalQuestion.count({ where: { subjectId } })).toBe(2)

    const { questionsDeleted } = await consent.withdrawEvalConsent(subjectId)
    expect(questionsDeleted).toBe(2)
    expect(await prisma.evalQuestion.count({ where: { subjectId } })).toBe(0)
    expect((await consent.evalConsentFor(subjectId)).consented).toBe(false)
  })

  // A leader's work is lost with it, and that is the right trade: the
  // alternative is keeping a member's private question because somebody had
  // done something useful with it.
  it('REGRESSION: takes the judgements with it', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const judgeId = await makeJudge()
    const { ownerId, documentId } = await makeLibrary([
      { content: 'Forgiveness is a decision.', vector: vectorAt(AXIS) },
    ])
    await consent.captureEvalQuestion({ ownerId, subjectId, questionText: 'Forgiveness?' })
    const question = await prisma.evalQuestion.findFirst({ where: { ownerId } })

    await judging.recordJudgement({
      questionId: question.id,
      passageKey: judging.passageKey(documentId, 0),
      relevant: true,
      judgedByUserId: judgeId,
    })
    expect(await prisma.evalJudgement.count({ where: { questionId: question.id } })).toBe(1)

    await consent.withdrawEvalConsent(subjectId)
    expect(await prisma.evalJudgement.count({ where: { questionId: question.id } })).toBe(0)
  })
})

describe('the judging queue', () => {
  // subjectId exists so a withdrawal can find what to purge, not so a leader
  // can work out who asked. Nothing in the queue may carry it.
  it('REGRESSION: never hands out who asked', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const { ownerId } = await makeLibrary([{ content: 'A passage.', vector: vectorAt(AXIS) }])
    await consent.captureEvalQuestion({ ownerId, subjectId, questionText: 'Who asked this?' })

    const queue = await judging.judgingQueue({ ownerId })
    expect(queue).toHaveLength(1)
    expect(Object.keys(queue[0]).sort()).toEqual(['capturedAt', 'id', 'questionText'])
    expect(JSON.stringify(queue)).not.toContain(subjectId)
  })

  it('shows only this library and only what is unjudged', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const judgeId = await makeJudge()
    const mine = await makeLibrary([{ content: 'Mine.', vector: vectorAt(AXIS) }])
    const theirs = await makeLibrary([{ content: 'Theirs.', vector: vectorAt(AXIS) }])

    await consent.captureEvalQuestion({ ownerId: mine.ownerId, subjectId, questionText: 'Mine?' })
    await consent.captureEvalQuestion({ ownerId: theirs.ownerId, subjectId, questionText: 'Theirs?' })

    expect((await judging.judgingQueue({ ownerId: mine.ownerId }))[0].questionText).toBe('Mine?')

    const question = await prisma.evalQuestion.findFirst({ where: { ownerId: mine.ownerId } })
    await judging.recordJudgement({
      questionId: question.id,
      passageKey: judging.passageKey(mine.documentId, 0),
      relevant: true,
      judgedByUserId: judgeId,
    })
    expect(await judging.judgingQueue({ ownerId: mine.ownerId })).toEqual([])
  })
})

describe('the candidate pool', () => {
  // The measurement property. Judging only what the answer returned can never
  // reveal a passage retrieval missed, so recall would be near 100% by
  // construction. The pool reads every arm far deeper than an answer does.
  it('REGRESSION: includes a passage the answer could not have reached', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)

    // Twelve passages on the query's own axis, plus one carrying a distinctive
    // phrase placed orthogonal to it. A six-hit answer cannot reach the last.
    const passages = [
      ...Array.from({ length: 12 }, (_, i) => ({
        content: `Filler passage ${i} about covenant and restoration.`,
        vector: vectorAt(AXIS),
      })),
      { content: 'The zarephath widow gave her last meal away.', vector: vectorAt(200) },
    ]
    const { ownerId } = await makeLibrary(passages)
    await consent.captureEvalQuestion({
      ownerId,
      subjectId,
      questionText: 'What about the zarephath widow?',
    })
    const question = await prisma.evalQuestion.findFirst({ where: { ownerId } })

    const pool = await judging.poolCandidates(question.id)
    const contents = pool.map((c: { content: string }) => c.content)
    expect(contents).toContain('The zarephath widow gave her last meal away.')
    // And the pool is wider than a turn's six.
    expect(pool.length).toBeGreaterThan(6)
  })

  // The depth itself, which the test above does not pin: there the target is
  // the keyword arm's only match, so it survives however shallow the pool is.
  // Here the target is beyond a shallow depth in EVERY arm -- ten passages are
  // both nearer by vector and heavier in the search term -- so a pool read only
  // as deep as an answer would miss it entirely.
  it('REGRESSION: reads each arm deeper than an answer does', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)

    const TERM = 'covenant'
    const TARGET = `A single mention of ${TERM} here.`
    const leaders = [0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08, 0.09, 0.1].map((angle) => ({
      content: `${`${TERM} `.repeat(6)}repeated for weight.`,
      vector: vectorAtAngle(angle),
    }))
    const { ownerId } = await makeLibrary([
      ...leaders,
      { content: TARGET, vector: vectorAtAngle(0.5) },
    ])
    await consent.captureEvalQuestion({
      ownerId,
      subjectId,
      questionText: `What does this library teach about ${TERM}?`,
    })
    const question = await prisma.evalQuestion.findFirst({ where: { ownerId } })

    // The premise, asserted rather than assumed: at an answer's depth neither
    // arm reaches the target.
    /* eslint-disable @typescript-eslint/no-var-requires */
    const search = require('@/lib/sermons/search')
    /* eslint-enable @typescript-eslint/no-var-requires */
    const shallowVector = await search.vectorArm({
      ownerId,
      queryEmbedding: queryVector,
      candidates: 6,
    })
    const shallowKeyword = await search.keywordArm({
      ownerId,
      queryText: `What does this library teach about ${TERM}?`,
      queryEmbedding: queryVector,
      candidates: 6,
    })
    expect(shallowVector.map((r: { content: string }) => r.content)).not.toContain(TARGET)
    expect(shallowKeyword.map((r: { content: string }) => r.content)).not.toContain(TARGET)

    // The conclusion: the pool has it anyway, because it reads deeper.
    const pool = await judging.poolCandidates(question.id)
    expect(pool.map((c: { content: string }) => c.content)).toContain(TARGET)
    expect(judging.POOL_DEPTH_PER_ARM).toBeGreaterThan(10)
  })

  it('lists each passage once, naming every arm that found it', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const { ownerId } = await makeLibrary([
      { content: 'Covenant and restoration together.', vector: vectorAt(AXIS) },
    ])
    await consent.captureEvalQuestion({
      ownerId,
      subjectId,
      questionText: 'Tell me about covenant restoration.',
    })
    const question = await prisma.evalQuestion.findFirst({ where: { ownerId } })

    const pool = await judging.poolCandidates(question.id)
    expect(pool).toHaveLength(1)
    expect(pool[0].foundBy.sort()).toEqual(['keyword', 'vector'])
  })

  it("REGRESSION: never pools another library's passage", async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const mine = await makeLibrary([{ content: 'Mine alone.', vector: vectorAt(AXIS) }])
    const theirs = await makeLibrary([{ content: 'Theirs alone.', vector: vectorAt(AXIS) }])

    await consent.captureEvalQuestion({ ownerId: mine.ownerId, subjectId, questionText: 'Alone?' })
    const question = await prisma.evalQuestion.findFirst({ where: { ownerId: mine.ownerId } })

    const pool = await judging.poolCandidates(question.id)
    const docs = pool.map((c: { documentId: string }) => c.documentId)
    expect(docs).toContain(mine.documentId)
    expect(docs).not.toContain(theirs.documentId)
  })

  it('carries a verdict already recorded, so a correction starts from it', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const judgeId = await makeJudge()
    const { ownerId, documentId } = await makeLibrary([
      { content: 'Already judged.', vector: vectorAt(AXIS) },
    ])
    await consent.captureEvalQuestion({ ownerId, subjectId, questionText: 'Judged?' })
    const question = await prisma.evalQuestion.findFirst({ where: { ownerId } })

    await judging.recordJudgement({
      questionId: question.id,
      passageKey: judging.passageKey(documentId, 0),
      relevant: false,
      judgedByUserId: judgeId,
    })
    const pool = await judging.poolCandidates(question.id)
    expect(pool[0].verdict).toBe(false)
  })
})

describe('recording a judgement', () => {
  it('replaces an earlier verdict rather than disagreeing with it', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const judgeId = await makeJudge()
    const { ownerId, documentId } = await makeLibrary([
      { content: 'A passage.', vector: vectorAt(AXIS) },
    ])
    await consent.captureEvalQuestion({ ownerId, subjectId, questionText: 'A question?' })
    const question = await prisma.evalQuestion.findFirst({ where: { ownerId } })
    const key = judging.passageKey(documentId, 0)

    await judging.recordJudgement({ questionId: question.id, passageKey: key, relevant: true, judgedByUserId: judgeId })
    await judging.recordJudgement({ questionId: question.id, passageKey: key, relevant: false, judgedByUserId: judgeId })

    const rows = await prisma.evalJudgement.findMany({ where: { questionId: question.id } })
    expect(rows).toHaveLength(1)
    expect(rows[0].relevant).toBe(false)
  })

  // A malformed key stores a judgement nothing could ever match, which
  // silently shrinks the set rather than failing.
  it('REGRESSION: refuses a passage key that is not documentId:ordinal', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const judgeId = await makeJudge()
    const { ownerId } = await makeLibrary([{ content: 'A passage.', vector: vectorAt(AXIS) }])
    await consent.captureEvalQuestion({ ownerId, subjectId, questionText: 'A question?' })
    const question = await prisma.evalQuestion.findFirst({ where: { ownerId } })

    for (const key of ['nonsense', ':0', 'doc:', 'doc:-1', 'doc:abc']) {
      await expect(
        judging.recordJudgement({
          questionId: question.id,
          passageKey: key,
          relevant: true,
          judgedByUserId: judgeId,
        })
      ).rejects.toThrow(/documentId:ordinal/)
    }
    expect(await prisma.evalJudgement.count({ where: { questionId: question.id } })).toBe(0)
  })

  // Enforced by a trigger rather than by this function, for the reason every
  // other tenancy invariant here is a trigger: the app is not the only thing
  // that connects to this database.
  it("REGRESSION: the database refuses a judgement against another library's passage", async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const judgeId = await makeJudge()
    const mine = await makeLibrary([{ content: 'Mine.', vector: vectorAt(AXIS) }])
    const theirs = await makeLibrary([{ content: 'Theirs.', vector: vectorAt(AXIS) }])

    await consent.captureEvalQuestion({ ownerId: mine.ownerId, subjectId, questionText: 'Mine?' })
    const question = await prisma.evalQuestion.findFirst({ where: { ownerId: mine.ownerId } })

    await expect(
      judging.recordJudgement({
        questionId: question.id,
        passageKey: judging.passageKey(theirs.documentId, 0),
        relevant: true,
        judgedByUserId: judgeId,
      })
    ).rejects.toThrow(/crosses libraries/)
    expect(await prisma.evalJudgement.count({ where: { questionId: question.id } })).toBe(0)
  })

  // A judgement about a withdrawn document's passage is a derivative of that
  // document, and the rights rules say derivatives go.
  it('REGRESSION: a deleted document takes its judgements with it', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const judgeId = await makeJudge()
    const { ownerId, documentId } = await makeLibrary([
      { content: 'Soon gone.', vector: vectorAt(AXIS) },
    ])
    await consent.captureEvalQuestion({ ownerId, subjectId, questionText: 'Gone?' })
    const question = await prisma.evalQuestion.findFirst({ where: { ownerId } })
    await judging.recordJudgement({
      questionId: question.id,
      passageKey: judging.passageKey(documentId, 0),
      relevant: true,
      judgedByUserId: judgeId,
    })

    await prisma.knowledgeDocument.delete({ where: { id: documentId } })
    expect(await prisma.evalJudgement.count({ where: { questionId: question.id } })).toBe(0)
    // The question itself survives: it was a real question, and the library may
    // answer it from something else later.
    expect(await prisma.evalQuestion.count({ where: { id: question.id } })).toBe(1)
  })
})

describe('the exported set', () => {
  async function judgedLibrary(count: number) {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const judgeId = await makeJudge()
    const { ownerId, documentId } = await makeLibrary([
      { content: 'Relevant passage.', vector: vectorAt(AXIS) },
      { content: 'Irrelevant passage.', vector: vectorAt(AXIS) },
    ])
    for (let i = 0; i < count; i++) {
      await consent.captureEvalQuestion({ ownerId, subjectId, questionText: `Question ${i}?` })
    }
    const questions = await prisma.evalQuestion.findMany({ where: { ownerId } })
    for (const question of questions) {
      await judging.recordJudgement({
        questionId: question.id,
        passageKey: judging.passageKey(documentId, 0),
        relevant: true,
        judgedByUserId: judgeId,
      })
      await judging.recordJudgement({
        questionId: question.id,
        passageKey: judging.passageKey(documentId, 1),
        relevant: false,
        judgedByUserId: judgeId,
      })
    }
    return { ownerId, documentId }
  }

  it('keeps only the passages judged relevant', async () => {
    const { ownerId, documentId } = await judgedLibrary(1)
    const set = await judging.exportEvalSet(ownerId)
    expect(set.questions).toHaveLength(1)
    expect(set.questions[0].relevantChunkIds).toEqual([judging.passageKey(documentId, 0)])
  })

  // Below a hundred, one question moves Recall@10 by a full percentage point.
  // The harness refuses to score a placeholder set, so a set being filled in
  // reports NOT MEASURED rather than a number off a handful of questions.
  it('REGRESSION: stays a placeholder until enough questions are judged', async () => {
    const { ownerId } = await judgedLibrary(2)
    const set = await judging.exportEvalSet(ownerId)
    expect(judging.MIN_JUDGED_QUESTIONS).toBe(100)
    expect(set.placeholder).toBe(true)
    expect(set.questions.length).toBeLessThan(judging.MIN_JUDGED_QUESTIONS)
  })

  // A question the library simply cannot answer is a real result about the
  // corpus. recallAt excludes it rather than scoring it, which is why it is
  // kept rather than dropped here.
  it('keeps a question judged to have no answering passage', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const judgeId = await makeJudge()
    const { ownerId, documentId } = await makeLibrary([
      { content: 'Nothing to do with it.', vector: vectorAt(AXIS) },
    ])
    await consent.captureEvalQuestion({ ownerId, subjectId, questionText: 'Unanswerable?' })
    const question = await prisma.evalQuestion.findFirst({ where: { ownerId } })
    await judging.recordJudgement({
      questionId: question.id,
      passageKey: judging.passageKey(documentId, 0),
      relevant: false,
      judgedByUserId: judgeId,
    })

    const set = await judging.exportEvalSet(ownerId)
    expect(set.questions).toHaveLength(1)
    expect(set.questions[0].relevantChunkIds).toEqual([])
  })

  it('leaves unjudged questions out', async () => {
    const subjectId = await makeSubject()
    await giveConsent(subjectId)
    const { ownerId } = await makeLibrary([{ content: 'A passage.', vector: vectorAt(AXIS) }])
    await consent.captureEvalQuestion({ ownerId, subjectId, questionText: 'Unjudged?' })
    const set = await judging.exportEvalSet(ownerId)
    expect(set.questions).toEqual([])
    expect(set.placeholder).toBe(true)
  })

  // The set travels. A leader's name is not something to carry into an
  // exported file, so it says how many judged rather than who.
  it('REGRESSION: names the judges by count, never by identity', async () => {
    const { ownerId } = await judgedLibrary(1)
    const set = await judging.exportEvalSet(ownerId)
    expect(set.authoredBy).toMatch(/\d+ judges? from this library/)
    expect(set.authoredBy).not.toMatch(/@|Fixture|Judge/)
  })

  it("carries the library's own tradition when it has stated one", async () => {
    const { ownerId } = await judgedLibrary(1)
    /* eslint-disable @typescript-eslint/no-var-requires */
    const tradition = require('@/lib/knowledge/tradition')
    /* eslint-enable @typescript-eslint/no-var-requires */
    await tradition.upsertTraditionProfile(ownerId, {
      tradition: 'Churches of Christ',
      guidance: 'Plain preaching.',
      active: true,
    })
    expect((await judging.exportEvalSet(ownerId)).tradition).toBe('Churches of Christ')
  })

  it('says so plainly when the library has stated no tradition', async () => {
    const { ownerId } = await judgedLibrary(1)
    expect((await judging.exportEvalSet(ownerId)).tradition).toBe('not stated by the library')
  })
})

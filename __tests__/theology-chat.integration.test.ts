/**
 * @jest-environment node
 */

/**
 * The comparison corpus as a source the assistant reads from.
 *
 * The property this file exists to prove is the whole reason the feature was
 * asked for: when a church member asks about a disputed subject, the
 * assistant's context carries CURATED SOURCES and an instruction to use them
 * instead of its own recollection. A model's memory of "the positions on
 * divorce and remarriage" is unsourced and unfalsifiable; a brief names
 * somebody a reader can go and read.
 *
 * So the tests check, in order of importance:
 *
 *   It fires only when a curated question matches. The corpus decides, not a
 *   classifier -- and a turn that drew on nothing records no audit row.
 *   The context tells the model not to fill gaps from its own knowledge.
 *   It fires for church members only, at their own churches' scope.
 *   It widens the scripture allowlist with CITATIONS and never with the prose
 *   of somebody's argument about a verse.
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

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const theologyChat = require('@/lib/theology/chat')
const curation = require('@/lib/theology/curation')
const settings = require('@/lib/theology/settings')
const { PLATFORM_SCRIPTURE_CONTEXT } = require('@/lib/scripture/context')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

// The canon and edition these fixtures are seeded in. Named outright rather
// than defaulted: src/lib/scripture/context.ts forbids the answer path falling
// back to the platform context silently, so every caller states its own.
const SCRIPTURE = PLATFORM_SCRIPTURE_CONTEXT

import { buildAllowlist } from '@/lib/scripture/allowlist'

const MATTHEW_19_9 =
  'I tell you that whoever puts away his wife, except for sexual immorality, and marries another, commits adultery; and he who marries her when she is put away commits adultery.'

const SUBJECT = 'What is the biblical position on divorce and remarriage?'

function unique(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

let churchId: string
let otherChurchId: string
let sourceId: string
let questionId: string

async function makeChurch(name: string): Promise<string> {
  const church = await prisma.church.create({
    data: { name, slug: unique(name.toLowerCase().replace(/\W+/g, '-')) },
    select: { id: true },
  })
  return church.id
}

beforeAll(async () => {
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as {
    current_database: string
  }[]
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${rows[0].current_database}".`)
  }

  await prisma.scriptureVerse.upsert({
    where: {
      translation_book_chapter_verse: {
        translation: 'WEB',
        book: 'Matthew',
        chapter: 19,
        verse: 9,
      },
    },
    create: {
      translation: 'WEB',
      book: 'Matthew',
      chapter: 19,
      verse: 9,
      text: MATTHEW_19_9,
      licenseNote: 'World English Bible, public domain',
    },
    update: {},
  })

  churchId = await makeChurch('Chat Alpha')
  otherChurchId = await makeChurch('Chat Beta')

  const org = await prisma.sourceOrganisation.create({
    data: { slug: unique('chat-org'), name: 'Alpha congregation', kind: 'CONGREGATION', churchId },
    select: { id: true },
  })
  sourceId = (
    await prisma.theologicalSource.create({
      data: {
        organisationId: org.id,
        churchId,
        kind: 'LECTURE',
        status: 'READY',
        visibility: 'TENANT',
        title: 'A lecture on marriage',
        author: 'A. Preacher',
      },
      select: { id: true },
    })
  ).id

  // A curated, PUBLISHED question for this church's own members.
  questionId = (
    await curation.createQuestion(
      churchId,
      {
        title: SUBJECT,
        status: 'PUBLISHED',
        visibility: 'TENANT',
        anchorCitations: ['Matthew 19:9'],
        sharedConvictions: ['Marriage is instituted by God.'],
        openDisagreements: ['Whether the exception permits remarriage.'],
      },
      'user-admin'
    )
  ).questionId

  const exception = await curation.createPosition(churchId, questionId, {
    label: 'The exception clause permits remarriage',
    claim: 'Sexual immorality is a ground, and the innocent party may remarry.',
  })
  const permanence = await curation.createPosition(churchId, questionId, {
    label: 'Permanence',
    claim: 'Remarriage after divorce is adultery in every case.',
  })

  const holder = await curation.createHolder(churchId, exception.positionId, {
    sourceId,
    holderName: 'A. Preacher',
    holderRole: 'Evangelist',
    excerpt: 'The exception names one ground, and naming it permits what it excepts.',
    excerptLocator: 'minute 31',
  })

  await curation.createEvidence(churchId, exception.positionId, {
    kind: 'SCRIPTURE',
    citations: ['Matthew 19:9'],
  })
  await curation.createEvidence(churchId, exception.positionId, {
    kind: 'INTERPRETATION',
    citations: ['Matthew 19:9'],
    // Deliberately names a verse in the prose that is NOT in the citations, to
    // prove the allowlist is not widened by scanning argument text.
    argument: 'Read beside Deuteronomy 24:1, the exception permits what it excepts.',
    holderId: holder.holderId,
  })
  await curation.createEvidence(churchId, permanence.positionId, {
    kind: 'INTERPRETATION',
    citations: ['Matthew 19:9'],
    argument: 'The exception permits separation, not remarriage.',
  })
}, 120000)

afterAll(async () => {
  await prisma.$disconnect()
})

describe('when it fires', () => {
  it('returns context for a member of the curating church asking the subject', async () => {
    const context = await theologyChat.comparisonContextForChat({
      scripture: SCRIPTURE,
      churchIds: [churchId],
      message: 'what is the biblical position on divorce and remarriage',
    })
    expect(context).not.toBeNull()
    expect(context.questionId).toBe(questionId)
    expect(context.questionTitle).toBe(SUBJECT)
  })

  it('REGRESSION: returns nothing for a member of no church', async () => {
    // This is a feature of the church membership system. A member with no
    // congregation has no scope to read the corpus at.
    expect(
      await theologyChat.comparisonContextForChat({
        scripture: SCRIPTURE,
        churchIds: [],
        message: 'what is the biblical position on divorce and remarriage',
      })
    ).toBeNull()
  })

  it("REGRESSION: returns nothing for another church, since the question is this church's", async () => {
    expect(
      await theologyChat.comparisonContextForChat({
        scripture: SCRIPTURE,
        churchIds: [otherChurchId],
        message: 'what is the biblical position on divorce and remarriage',
      })
    ).toBeNull()
  })

  it('returns nothing when no curated question matches', async () => {
    // The corpus decides. Nobody has catalogued this, so the assistant answers
    // as it did before rather than being handed a brief about something else.
    expect(
      await theologyChat.comparisonContextForChat({
        scripture: SCRIPTURE,
        churchIds: [churchId],
        message: 'how do I rebuild trust after a betrayal',
      })
    ).toBeNull()
  })

  it('returns nothing on a single shared word', async () => {
    // A brief assembled against the wrong question is more misleading than no
    // brief: every position in it looks authoritative and none is on point.
    expect(
      await theologyChat.comparisonContextForChat({
        scripture: SCRIPTURE,
        churchIds: [churchId],
        message: 'marriage',
      })
    ).toBeNull()
  })

  it('returns nothing for an empty message', async () => {
    expect(
      await theologyChat.comparisonContextForChat({ scripture: SCRIPTURE, churchIds: [churchId], message: '   ' })
    ).toBeNull()
  })

  it('REGRESSION: records no audit row for a turn that drew on nothing', async () => {
    const before = await prisma.comparisonBriefRun.count({ where: { churchId } })
    await theologyChat.comparisonContextForChat({
      scripture: SCRIPTURE,
      churchIds: [churchId],
      message: 'how do I rebuild trust after a betrayal',
    })
    // A member whose turn used no brief has not researched anything, and the
    // analytics table should not say they did.
    expect(await prisma.comparisonBriefRun.count({ where: { churchId } })).toBe(before)
  })

  it('records an audit row, with a hash and never the message, when it does fire', async () => {
    const sensitive = 'can I remarry after what my husband did about divorce and remarriage'
    await theologyChat.comparisonContextForChat({
      scripture: SCRIPTURE,
      churchIds: [churchId],
      message: sensitive,
      subjectId: null,
    })
    const run = await prisma.comparisonBriefRun.findFirst({
      where: { churchId, questionId },
      orderBy: { createdAt: 'desc' },
      select: { queryHash: true, positionCount: true, scopeBands: true },
    })
    expect(run?.queryHash).toMatch(/^[0-9a-f]{64}$/)
    expect(run?.queryHash).not.toContain('husband')
    expect(run?.positionCount).toBe(2)
    expect(run?.scopeBands).toBe('TENANT,SHARED_RESEARCH,PUBLIC')
  })

  it("honours a church that reads its own material only", async () => {
    await settings.setComparisonScope(churchId, 'OWN_ONLY')
    try {
      // The question and its source are this church's own, so the brief still
      // comes back -- narrowing the scope must not break a church's access to
      // what it curated itself.
      const context = await theologyChat.comparisonContextForChat({
        scripture: SCRIPTURE,
        churchIds: [churchId],
        message: 'what is the biblical position on divorce and remarriage',
      })
      expect(context).not.toBeNull()
      expect(context.grounding).toContain('its own material')
    } finally {
      await settings.setComparisonScope(churchId, 'SHARED')
    }
  })
})

describe('what the context tells the model', () => {
  let grounding: string

  beforeAll(async () => {
    const context = await theologyChat.comparisonContextForChat({
      scripture: SCRIPTURE,
      churchIds: [churchId],
      message: 'what is the biblical position on divorce and remarriage',
    })
    grounding = context.grounding
  })

  it('REGRESSION: tells the model to answer from the brief, not from its own knowledge', async () => {
    // The instruction that makes this a SOURCE rather than a prompt for
    // recall. It is the reason the feature was asked for.
    expect(grounding).toContain('ONLY from the brief above')
    expect(grounding).toContain('Do not add positions')
    expect(grounding).toContain('from your own knowledge')
    expect(grounding).toContain('rather than\n  filling the gap yourself')
  })

  it('tells the model to answer a person before surveying positions', async () => {
    // Somebody writing about their own marriage is not asking for a seminar.
    expect(grounding).toContain('describing their own situation')
    expect(grounding).toContain('answer them as a person first')
    expect(grounding).toContain('elders or minister')
  })

  it('tells the model not to blur whose teaching a position is', async () => {
    expect(grounding).toContain('Name the congregation, college or journal')
  })

  it('tells the model it is not the arbiter', async () => {
    expect(grounding).toContain('You are not the arbiter')
    expect(grounding).toContain('Do NOT decide which position is correct')
  })

  it('carries the positions, the holders and the verified verse', async () => {
    expect(grounding).toContain('The exception clause permits remarriage')
    expect(grounding).toContain('Permanence')
    expect(grounding).toContain('A. Preacher, Evangelist')
    expect(grounding).toContain(MATTHEW_19_9)
  })

  it('gives the verse wording exactly once', async () => {
    expect(grounding.split(MATTHEW_19_9).length - 1).toBe(1)
  })

  it('marks the editorial statements as a curator\'s, not computed', async () => {
    expect(grounding).toContain('written by a human curator, not computed')
    expect(grounding).toContain('Marriage is instituted by God.')
  })

  it('shows where the positions read the same text differently', async () => {
    expect(grounding).toContain('WHERE THEY READ THE SAME TEXT DIFFERENTLY')
    expect(grounding).toContain('The exception permits separation, not remarriage.')
  })
})

describe('the scripture allowlist', () => {
  it('REGRESSION: widens by citation only, never by scanning an argument\'s prose', async () => {
    const context = await theologyChat.comparisonContextForChat({
      scripture: SCRIPTURE,
      churchIds: [churchId],
      message: 'what is the biblical position on divorce and remarriage',
    })

    const allowed = buildAllowlist(context.allowlistSources)
    expect(allowed).toContain('Matthew 19:9')
    // One curated argument mentions Deuteronomy 24:1 in its prose while citing
    // only Matthew 19:9. Passing arguments as bodies would let a curator's
    // sentence quietly widen what the model may cite.
    expect(allowed).not.toContain('Deuteronomy 24:1')

    // And nothing is passed as a body at all, which is what makes that hold.
    for (const source of context.allowlistSources) {
      expect(source.body).toBeUndefined()
    }
  })

  it('hands the source prose to the verifier for echo labelling', async () => {
    const context = await theologyChat.comparisonContextForChat({
      scripture: SCRIPTURE,
      churchIds: [churchId],
      message: 'what is the biblical position on divorce and remarriage',
    })
    // So a mis-worded quotation that merely repeats a published lecture is
    // labelled as echoing the source rather than read as the model's
    // invention. It is still cut either way.
    expect(context.sourceText).toContain(MATTHEW_19_9)
    expect(context.sourceText).toContain('The exception names one ground')
  })
})

describe('the chat prompt budget', () => {
  it('bounds how many positions reach one turn, and says it trimmed them', async () => {
    const big = (
      await curation.createQuestion(
        churchId,
        { title: unique('A crowded subject about church discipline practice'), status: 'PUBLISHED' },
        'user-admin'
      )
    ).questionId

    for (let i = 0; i < theologyChat.MAX_CHAT_POSITIONS + 3; i += 1) {
      const { positionId } = await curation.createPosition(churchId, big, {
        label: `View ${i}`,
        claim: `Claim ${i}.`,
      })
      await curation.createEvidence(churchId, positionId, {
        kind: 'INTERPRETATION',
        citations: ['Matthew 19:9'],
        argument: `Reasoning ${i}.`,
      })
    }

    const question = await prisma.theologicalQuestion.findUnique({
      where: { id: big },
      select: { title: true },
    })
    const context = await theologyChat.comparisonContextForChat({
      scripture: SCRIPTURE,
      churchIds: [churchId],
      message: question!.title,
    })

    expect(context).not.toBeNull()
    expect(context.grounding).toContain(`View ${theologyChat.MAX_CHAT_POSITIONS - 1}`)

    // REGRESSION: every trimmed position is gone from the WHOLE block, not
    // just from the positions list. The caveats are derived from the positions
    // and one of them names each position with no reachable holder, so an
    // earlier version that appended to the original caveats put all eight
    // labels back into the prompt it had just trimmed to five.
    for (let i = theologyChat.MAX_CHAT_POSITIONS; i < theologyChat.MAX_CHAT_POSITIONS + 3; i += 1) {
      expect(context.grounding).not.toContain(`View ${i}`)
    }
    // Said rather than hidden: a trimmed brief that claims to be the whole
    // picture is the over-claiming this feature exists to stop.
    expect(context.grounding).toContain(`${theologyChat.MAX_CHAT_POSITIONS} of`)
    expect(context.grounding).toContain('curated positions')
  })

  it('returns nothing when a matched question has no positions', async () => {
    // A question with no positions is a title, not a comparison. Handing the
    // model an empty brief would invite it to fill the gap from memory.
    const empty = (
      await curation.createQuestion(
        churchId,
        { title: unique('An empty subject about instrumental music worship'), status: 'PUBLISHED' },
        'user-admin'
      )
    ).questionId
    const question = await prisma.theologicalQuestion.findUnique({
      where: { id: empty },
      select: { title: true },
    })
    expect(
      await theologyChat.comparisonContextForChat({
        scripture: SCRIPTURE,
        churchIds: [churchId],
        message: question!.title,
      })
    ).toBeNull()
  })
})

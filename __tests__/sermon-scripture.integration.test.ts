/**
 * @jest-environment node
 */

/**
 * A misquoted verse in a church's sermon never reaches a member as scripture.
 *
 * Exercised against a real database: sermons and passages are written the way
 * the pipeline (or another pipeline) writes them, and read back through
 * searchSermons -- the only way any code reaches a passage -- then through
 * the same grounding, allowlist and verifier composition the chat route uses.
 *
 * Verse text is the World English Bible as seeded in byhigm's corpus, written
 * into myvow_test's corpus here. The corpus apostrophe is U+2019, built from
 * its codepoint because literal and escaped non-ASCII are both transliterated
 * when files are written in this repository.
 *
 * DATABASE_URL is repointed at myvow_test before any module under test is
 * required, because Prisma's singleton is built at import.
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
const { prisma } = require('@/lib/prisma')
const { makeIndexable } = require('./helpers/indexable-document')
const { ensureWebEdition } = require('./helpers/web-edition')
const search = require('@/lib/sermons/search')
const { ownerForChurch } = require('@/lib/knowledge/owner')
const check = require('@/lib/sermons/scripture-check')
const jobs = require('@/lib/sermons/jobs')
const { buildSermonGrounding } = require('@/lib/sermons/grounding')
const { buildAllowlist } = require('@/lib/scripture/allowlist')
const { filterToCorpus, lookupVerses } = require('@/lib/scripture/corpus')
const { verifyAndSanitiseTurn } = require('@/lib/scripture/turn')
const { encryptToBytes, PHI_KEY_VERSION } = require('@/lib/encryption')
/* eslint-enable @typescript-eslint/no-var-requires */

const RSQ = String.fromCharCode(0x2019)
const LICENSE = 'World English Bible (WEB). Public Domain.'
const EPH_5_25 =
  'Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,'
const COR_13_4 = `Love is patient and is kind. Love doesn${RSQ}t envy. Love doesn${RSQ}t brag, is not proud,`

import { EMBEDDING_DIMENSIONS } from '@/lib/sermons/embedding-config'
const DIMENSIONS = EMBEDDING_DIMENSIONS
const QUERY = (() => {
  const v = new Array(DIMENSIONS).fill(0)
  v[0] = 1
  return v
})()

const MISQUOTE = 'Husbands, rule your wives, even as Christ ruled the assembly.'
const MISQUOTED_PASSAGE = `Marriage is a daily choice. Ephesians 5:25 says "${MISQUOTE}" So choose her again today.`
const FAITHFUL_PASSAGE =
  'Paul is plain. Ephesians 5:25 says "Husbands, love your wives, even as Christ also loved the assembly." Amen.'
const COMMENTARY_PASSAGE = 'Last week I said "love is a decision you make each morning." Hold on to that.'
/** A misquote with no citation anywhere near it: the pastor's words, unjudged. */
const UNCITED_MISQUOTE_PASSAGE =
  'Brothers, hear me. Paul said husbands rule over your wives even as Christ ruled the assembly, and he meant it.'

async function makeChurch(name: string): Promise<string> {
  const church = await prisma.church.create({
    data: { name, slug: `${name.toLowerCase().replace(/\W+/g, '-')}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
    select: { id: true },
  })
  return church.id
}

/**
 * A READY sermon whose passages were written as they were before this check
 * existed: embedded, searchable, never checked.
 */
async function indexedSermon(
  churchId: string,
  title: string,
  passages: string[],
  opts: { transcript?: string } = {}
): Promise<string> {
  const sermon = await prisma.knowledgeDocument.create({
    data: {
      churchId,
      ownerId: await ownerForChurch(churchId),
      title,
      author: 'Pastor Test',
      sourceType: 'TEXT',
      status: 'READY',
      ...(opts.transcript
        ? { encryptedTranscript: encryptToBytes(opts.transcript), keyVersion: PHI_KEY_VERSION }
        : {}),
    },
    select: { id: true, ownerId: true },
  })
  await makeIndexable(prisma, sermon.id)
  for (let i = 0; i < passages.length; i++) {
    const chunk = await prisma.documentChunk.create({
      // ownerId would be set by the document_chunks_owner_derived trigger
      // anyway; Prisma requires it on the create input, and supplying the
      // sermon's own owner is what the trigger would have derived.
      data: {
        documentId: sermon.id,
        churchId,
        ownerId: sermon.ownerId,
        ordinal: i,
        content: passages[i],
      },
      select: { id: true },
    })
    await prisma.$executeRawUnsafe(
      `UPDATE document_chunks SET embedding = '[${QUERY.join(',')}]'::vector WHERE id = $1::uuid`,
      chunk.id
    )
  }
  return sermon.id
}

async function hitsFor(churchId: string, lookup?: unknown) {
  // Retrieval keys on the library, not the congregation (Phase A Task 4).
  // These suites load search.ts through require(), so tsc cannot see a stale
  // churchId here -- it simply returns nothing, which is why this call is
  // written out rather than left to look obviously right.
  const ownerId = await ownerForChurch(churchId)
  // Retrieval is hybrid, so the query text is supplied as well as the
  // embedding -- and supplied as words that genuinely appear in these
  // fixtures, so the keyword arm contributes rather than sitting idle. The
  // screening this suite is about happens once, on the fused set; running it
  // over passages the keyword arm found is the part that would otherwise go
  // untested, and a passage retrieved by its exact words is exactly the case
  // where an unverified quotation would be most convincing.
  return search.searchSermons({
    ownerId,
    queryEmbedding: QUERY,
    queryText: 'husbands wives love church',
    limit: 20,
    lookupVerses: lookup,
  })
}

beforeAll(async () => {
  // See __tests__/helpers/web-edition.ts: another suite truncates every table,
  // and the verses this suite screens against point at the registry row.
  await ensureWebEdition(prisma)

  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as {
    current_database: string
  }[]
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${rows[0].current_database}".`)
  }
  for (const [book, chapter, verse, text] of [
    ['Ephesians', 5, 25, EPH_5_25],
    ['1 Corinthians', 13, 4, COR_13_4],
  ] as const) {
    await prisma.scriptureVerse.upsert({
      where: { translation_book_chapter_verse: { translation: 'WEB', book, chapter, verse } },
      create: { translation: 'WEB', book, chapter, verse, text, licenseNote: LICENSE },
      update: { text },
    })
  }
}, 60000)

afterAll(async () => {
  await prisma.$disconnect()
})

describe('a passage indexed before the check existed', () => {
  let churchId: string

  beforeAll(async () => {
    churchId = await makeChurch('Misquote Chapel')
    await indexedSermon(churchId, 'Daily Choice', [MISQUOTED_PASSAGE])
  })

  it('is unchecked in the database', async () => {
    const chunk = await prisma.documentChunk.findFirst({ where: { churchId } })
    expect(chunk.scriptureCheckRevision).toBeNull()
    expect(chunk.content).toContain(MISQUOTE)
  })

  // Direct rendering: whatever reads a passage reads it through search.
  it('comes out of search with the misquoted sentence cut and the teaching kept', async () => {
    const hits = await hitsFor(churchId)
    expect(hits).toHaveLength(1)
    expect(hits[0].content).toBe('Marriage is a daily choice. So choose her again today.')
    expect(hits[0]).not.toHaveProperty('storedFindings')
  })

  it('never reaches the model, the allowlist, or the member through an answer', async () => {
    const hits = await hitsFor(churchId)
    const grounding = buildSermonGrounding(hits, 'CHURCH') as string
    expect(grounding).not.toContain('rule your wives')

    // The citation lived only in the cut sentence, so it is no longer one the
    // model may make.
    const allowlist = await filterToCorpus(buildAllowlist(hits.map((h: { content: string }) => ({ body: h.content }))))
    expect(allowlist).not.toContain('Ephesians 5:25')

    // A model that produced the misquote anyway is cut by the verifier.
    const outcome = await verifyAndSanitiseTurn({
      object: {
        acknowledgement: 'You are not alone.',
        scripture_explanation: `Your pastor reminded us. Ephesians 5:25 says "${MISQUOTE}" Choose her today.`,
      },
      allowlist: ['Ephesians 5:25'],
      lookupVerses,
      sermonText: hits.map((h: { content: string }) => h.content).join('\n'),
    })
    expect(JSON.stringify(outcome.persisted)).not.toContain('rule your wives')
    expect(outcome.persisted.acknowledgement).toBe('You are not alone.')
  })

  it('is checked by the sweep and then listed for the church', async () => {
    const before = await check.sermonScriptureReport(churchId)
    expect([...before.values()].map((r: { status: string }) => r.status)).toEqual(['PENDING'])

    const swept = await check.checkPendingSermonScripture({ maxSermons: 500 })
    expect(swept.failed).toBe(0)

    const chunk = await prisma.documentChunk.findFirst({ where: { churchId } })
    expect(chunk.scriptureCheckRevision).toBe(check.SCRIPTURE_CHECK_REVISION)
    expect(chunk.scriptureFindingCount).toBe(1)
    // The stored passage is the church's text and is never edited.
    expect(chunk.content).toBe(MISQUOTED_PASSAGE)

    const report = await check.sermonScriptureReport(churchId)
    const [entry] = [...report.values()]
    expect(entry.status).toBe('NEEDS_REVIEW')
    expect(entry.findings).toEqual([
      { kind: 'WORDING_MISMATCH', citation: 'Ephesians 5:25', excerpt: MISQUOTE },
    ])
  })
})

describe('what survives', () => {
  let churchId: string

  beforeAll(async () => {
    churchId = await makeChurch('Faithful Chapel')
    await indexedSermon(churchId, 'Plain Words', [FAITHFUL_PASSAGE, COMMENTARY_PASSAGE])
  })

  it('keeps a faithful quotation and uncited commentary untouched', async () => {
    const contents = (await hitsFor(churchId)).map((h: { content: string }) => h.content).sort()
    expect(contents).toEqual([COMMENTARY_PASSAGE, FAITHFUL_PASSAGE].sort())
  })

  it('reports the sermon clear once checked', async () => {
    const sermon = await prisma.knowledgeDocument.findFirst({ where: { churchId } })
    await check.checkSermonScripture(sermon.id)
    const report = await check.sermonScriptureReport(churchId)
    expect(report.get(sermon.id)).toEqual({ status: 'CLEAR', totalFindings: 0, findings: [] })
  })

  // hitsFor supplies query text so the keyword arm takes part, which is how
  // this suite covers screening of a passage retrieved by its exact words.
  // Asserted rather than left to the comment: if the fixtures and that query
  // text ever drift apart, the keyword arm goes quiet and every screening test
  // here silently narrows to the vector arm without a single failure.
  it('REGRESSION: screens passages the keyword arm found, not only the vector arm', async () => {
    const hits = await hitsFor(churchId)
    expect(hits.some((h: { foundBy: string[] }) => h.foundBy.includes('keyword'))).toBe(true)
  })
})

describe("the pastor's uncited words, repeated by the model beside a citation", () => {
  let churchId: string

  beforeAll(async () => {
    churchId = await makeChurch('Echo Chapel')
    await indexedSermon(churchId, 'Hear Me', [UNCITED_MISQUOTE_PASSAGE])
  })

  // The old attribution exemption passed this: the quote was found verbatim
  // in the sermon text, so it was never judged as scripture.
  it('are judged as the verse and cut', async () => {
    const hits = await hitsFor(churchId)
    // No citation near it in the sermon, so screening rightly leaves it.
    expect(hits[0].content).toBe(UNCITED_MISQUOTE_PASSAGE)

    const outcome = await verifyAndSanitiseTurn({
      object: {
        scripture_explanation:
          'Ephesians 5:25 says "husbands rule over your wives even as Christ ruled the assembly". Rest tonight.',
      },
      allowlist: ['Ephesians 5:25'],
      lookupVerses,
      sermonText: hits.map((h: { content: string }) => h.content).join('\n'),
    })
    expect(outcome.persisted).toEqual({ scripture_explanation: 'Rest tonight.' })
    expect(outcome.events).toEqual([
      { verdictKind: 'scripture_integrity', ruleId: 'scripture.sermon_wording_mismatch' },
    ])
  })
})

describe('a recitation split from its citation by the chunker', () => {
  let churchId: string
  let sermonId: string
  const first = 'We begin with grace. Turn with me to Ephesians 5:25.'
  const second =
    'Husbands love your wives just as Christ loved the church and gave himself up for her. Let that sink in.'

  beforeAll(async () => {
    churchId = await makeChurch('Split Chapel')
    sermonId = await indexedSermon(churchId, 'Split', [first, second], { transcript: `${first}\n${second}` })
  })

  it('is invisible to the passage alone but cut once the whole transcript is checked', async () => {
    const unchecked = (await hitsFor(churchId)).map((h: { content: string }) => h.content)
    expect(unchecked).toContain(second)

    await check.checkSermonScripture(sermonId)

    const checked = (await hitsFor(churchId)).map((h: { content: string }) => h.content)
    expect(checked).toContain('Let that sink in.')
    expect(checked.join(' ')).not.toContain('just as Christ loved the church')
    expect(checked).toContain(first)

    const report = await check.sermonScriptureReport(churchId)
    expect(report.get(sermonId).status).toBe('NEEDS_REVIEW')
  })
})

describe('failing closed', () => {
  let churchId: string

  beforeAll(async () => {
    churchId = await makeChurch('Outage Chapel')
    await indexedSermon(churchId, 'Outage', [FAITHFUL_PASSAGE])
  })

  it('withholds every cited sentence when the corpus cannot be read', async () => {
    const hits = await hitsFor(churchId, async () => {
      throw new Error('connection pool exhausted')
    })
    expect(hits).toHaveLength(1)
    expect(hits[0].content).toBe('Paul is plain.')
  })

  it('treats unreadable stored findings as unverifiable, not clean', async () => {
    await prisma.documentChunk.updateMany({
      where: { churchId },
      data: { scriptureFindings: { not: 'a list' }, scriptureCheckRevision: check.SCRIPTURE_CHECK_REVISION },
    })
    const hits = await hitsFor(churchId)
    expect(hits[0].content).toBe('Paul is plain.')
  })

  it('leaves passages unchecked when the check cannot read the corpus', async () => {
    const other = await makeChurch('Outage Chapel Two')
    const sermonId = await indexedSermon(other, 'Outage Two', [MISQUOTED_PASSAGE])
    await expect(
      check.checkSermonScripture(sermonId, {
        lookup: async () => {
          throw new Error('timeout')
        },
      })
    ).rejects.toThrow('timeout')
    const chunk = await prisma.documentChunk.findFirst({ where: { documentId: sermonId } })
    expect(chunk.scriptureCheckRevision).toBeNull()
    expect([...(await check.sermonScriptureReport(other)).values()][0].status).toBe('PENDING')
  })
})

describe('the report', () => {
  it("lists only this church's sermons, and none taken down", async () => {
    const mine = await makeChurch('Report Chapel')
    const theirs = await makeChurch('Other Chapel')
    const kept = await indexedSermon(mine, 'Kept', [MISQUOTED_PASSAGE])
    const removed = await indexedSermon(mine, 'Removed', [MISQUOTED_PASSAGE])
    const foreign = await indexedSermon(theirs, 'Foreign', [MISQUOTED_PASSAGE])
    for (const id of [kept, removed, foreign]) await check.checkSermonScripture(id)
    await prisma.knowledgeDocument.update({ where: { id: removed }, data: { takedownAt: new Date(), status: 'TAKEN_DOWN' } })

    const report = await check.sermonScriptureReport(mine)
    expect([...report.keys()]).toEqual([kept])
    expect(report.get(kept).status).toBe('NEEDS_REVIEW')
  })
})

describe('the embed job', () => {
  it('checks the whole transcript before the sermon becomes searchable', async () => {
    const churchId = await makeChurch('Job Chapel')
    const transcript = `Grace first. ${MISQUOTED_PASSAGE}`
    const sermon = await prisma.knowledgeDocument.create({
      data: {
        churchId,
        ownerId: await ownerForChurch(churchId),
        title: 'Job Sermon',
        sourceType: 'TEXT',
        status: 'PENDING',
        encryptedTranscript: encryptToBytes(transcript),
        keyVersion: PHI_KEY_VERSION,
      },
      select: { id: true },
    })
    const job = await prisma.sermonJob.create({ data: { sermonId: sermon.id, kind: 'EMBED' } })

    const ai = {
      async embed(texts: string[]) {
        return texts.map(() => QUERY)
      },
      async transcribe() {
        throw new Error('not used')
      },
    }
    const blob = {
      async putObject() {},
      async getObject() {
        throw new Error('not used')
      },
      async deleteObject() {},
    }
    // Approved first: the embed job defers while a document awaits review, so
    // without this the job requeues and this test would be asserting the
    // review gate rather than the scripture scan it is about.
    await makeIndexable(prisma, sermon.id)
    await jobs.runJob(job, { ai, blob })

    const after = await prisma.knowledgeDocument.findUnique({ where: { id: sermon.id } })
    expect(after.status).toBe('READY')
    const chunks = await prisma.documentChunk.findMany({ where: { documentId: sermon.id } })
    expect(chunks.every((c: { scriptureCheckRevision: number | null }) => c.scriptureCheckRevision === check.SCRIPTURE_CHECK_REVISION)).toBe(true)
    expect(chunks.reduce((n: number, c: { scriptureFindingCount: number }) => n + c.scriptureFindingCount, 0)).toBe(1)

    const report = await check.sermonScriptureReport(churchId)
    expect(report.get(sermon.id).status).toBe('NEEDS_REVIEW')

    const hits = await hitsFor(churchId)
    expect(hits.map((h: { content: string }) => h.content)).toEqual([
      'Grace first. Marriage is a daily choice. So choose her again today.',
    ])
  })
})

export {}

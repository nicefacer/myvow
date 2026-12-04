/**
 * @jest-environment node
 */

// Makes this file a module; see __tests__/test-files-are-modules.test.ts.
export {}

/**
 * The citation arm: a reference matched as a reference.
 *
 * "What has been taught on Ephesians 5:25" is the query neither other arm
 * answers. The vector arm returns passages thematically about marriage. The
 * keyword arm matches "ephesians", "5" and "25" wherever they fall, so
 * Ephesians 5:2 qualifies on two tokens out of three. This suite asserts that
 * difference rather than assuming it -- the keyword arm's wrong answer is
 * checked too, because an arm that merely duplicated the keyword arm would
 * cost a query per turn and buy nothing.
 *
 * Two properties beyond retrieval, both of which fall out of indexing the
 * SCREENED passage under the library's own canon:
 *
 *   * A misquoted citation is not findable by that citation. The sentence is
 *     cut before a member sees it, so the index must not point at it either.
 *   * Whether Sirach is indexed depends on the library's canon, because for a
 *     Protestant library Sirach is not a book.
 *
 * And the tenancy filter is leak-tested against this arm alone, as the other
 * two are: a third retrieval path is a third chance to leak, and a fused
 * result that happens not to leak says nothing about its inputs.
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
const { ensureWebEdition } = require('./helpers/web-edition')
const { makeIndexable } = require('./helpers/indexable-document')
const { ownerForChurch } = require('@/lib/knowledge/owner')
const search = require('@/lib/sermons/search')
const check = require('@/lib/sermons/scripture-check')
const { EMBEDDING_DIMENSIONS } = require('@/lib/sermons/embedding-config')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()
const suffix = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

/** Ephesians 5:25 and 5:2, as the WEB carries them. */
const EPH_525 =
  'Husbands, love your wives, even as Christ also loved the assembly and gave himself up for her,'
const EPH_52 =
  'Walk in love, even as Christ also loved you and gave himself up for us, a sacrifice and offering to God for a sweet-smelling fragrance.'

const QUERY = new Array(EMBEDDING_DIMENSIONS).fill(0)
QUERY[0] = 1

const FAITHFUL_525 = `Ephesians 5:25 says "${EPH_525}" That is the measure.`
const FAITHFUL_52 = `Ephesians 5:2 says "${EPH_52}" Walk in it.`
// The same reference, misquoted. The verifier cuts this sentence, so the
// citation must not reach the index.
const MISQUOTED_525 = 'Ephesians 5:25 says "Husbands, rule your wives." Remember that.'

async function seedVerses(): Promise<void> {
  await ensureWebEdition(prisma)
  for (const [chapter, verse, text] of [
    [5, 25, EPH_525],
    [5, 2, EPH_52],
  ] as Array<[number, number, string]>) {
    await prisma.scriptureVerse.upsert({
      where: {
        translation_book_chapter_verse: { translation: 'WEB', book: 'Ephesians', chapter, verse },
      },
      create: { translation: 'WEB', book: 'Ephesians', chapter, verse, text, licenseNote: 'WEB.' },
      update: { text },
    })
  }
}

/** A library holding one document whose passages are the given texts, checked. */
async function library(
  name: string,
  passages: string[]
): Promise<{ ownerId: string; sermonId: string; contents: string[] }> {
  const church = await prisma.church.create({
    data: { name: `${name} ${suffix()}`, slug: `${name.toLowerCase()}-${suffix()}` },
    select: { id: true },
  })
  const ownerId = await ownerForChurch(church.id)
  const sermon = await prisma.knowledgeDocument.create({
    data: {
      churchId: church.id,
      ownerId,
      title: `${name} sermon`,
      author: 'Pastor Test',
      sourceType: 'TEXT',
      status: 'READY',
    },
    select: { id: true },
  })
  await makeIndexable(prisma, sermon.id)

  for (let i = 0; i < passages.length; i++) {
    const chunk = await prisma.documentChunk.create({
      data: {
        documentId: sermon.id,
        churchId: church.id,
        ownerId,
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

  // What writes the citations column. Nothing else does, which is why the
  // revision bump is the backfill.
  await check.checkSermonScripture(sermon.id)
  return { ownerId, sermonId: sermon.id, contents: passages }
}

let own: { ownerId: string; sermonId: string }
let other: { ownerId: string; sermonId: string }

beforeAll(async () => {
  const rows = await prisma.$queryRawUnsafe('SELECT current_database()')
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`connected to ${rows[0].current_database}, refusing to write`)
  }
  await seedVerses()
  own = await library('Citearm', [FAITHFUL_525, FAITHFUL_52, MISQUOTED_525])
  other = await library('Citeother', [FAITHFUL_525])
}, 120000)

afterAll(async () => {
  await prisma.$disconnect()
})

describe('what reaches the citations column', () => {
  it('records the reference a passage carries, canonically', async () => {
    const rows = await prisma.documentChunk.findMany({
      where: { documentId: own.sermonId },
      orderBy: { ordinal: 'asc' },
      select: { ordinal: true, citations: true },
    })
    expect(rows[0].citations).toEqual(['Ephesians 5:25'])
    expect(rows[1].citations).toEqual(['Ephesians 5:2'])
  })

  // The sentence is cut before a member sees it, so the index must not point
  // at it. Indexing the raw content would make the index disagree with what
  // anyone can read, and searching a reference would return the sermons that
  // got it wrong.
  it('REGRESSION: leaves out a citation whose sentence the verifier cuts', async () => {
    const row = await prisma.documentChunk.findFirst({
      where: { documentId: own.sermonId, ordinal: 2 },
      select: { citations: true, scriptureFindingCount: true },
    })
    expect(row.scriptureFindingCount).toBeGreaterThan(0)
    expect(row.citations).toEqual([])
  })
})

describe('citation arm tenancy', () => {
  const CANDIDATES = 10

  // Built the way the other arms' leak tests are: the other library's passage
  // carries exactly the citation being searched for, so a leak would be the
  // single result rather than something buried.
  it("REGRESSION: never returns another library's passage carrying the same citation", async () => {
    const rows = await search.citationArm({
      ownerId: own.ownerId,
      citations: ['Ephesians 5:25'],
      queryEmbedding: QUERY,
      candidates: CANDIDATES,
    })
    expect(rows.map((r: { sermonId: string }) => r.sermonId)).not.toContain(other.sermonId)
    for (const r of rows) expect(r.sermonId).toBe(own.sermonId)
  })

  it('REGRESSION: excludes a document that is not READY', async () => {
    await prisma.knowledgeDocument.update({
      where: { id: own.sermonId },
      data: { status: 'EMBEDDING' },
    })
    try {
      const rows = await search.citationArm({
        ownerId: own.ownerId,
        citations: ['Ephesians 5:25'],
        queryEmbedding: QUERY,
        candidates: CANDIDATES,
      })
      expect(rows).toEqual([])
    } finally {
      await prisma.knowledgeDocument.update({
        where: { id: own.sermonId },
        data: { status: 'READY' },
      })
    }
  })

  it('REGRESSION: excludes a taken-down document', async () => {
    await prisma.knowledgeDocument.update({
      where: { id: own.sermonId },
      data: { status: 'TAKEN_DOWN', takedownAt: new Date() },
    })
    try {
      const rows = await search.citationArm({
        ownerId: own.ownerId,
        citations: ['Ephesians 5:25'],
        queryEmbedding: QUERY,
        candidates: CANDIDATES,
      })
      expect(rows).toEqual([])
    } finally {
      await prisma.knowledgeDocument.update({
        where: { id: own.sermonId },
        data: { status: 'READY', takedownAt: null },
      })
    }
  })

  // The redundant filter, proved load-bearing for this arm too. Either filter
  // alone excludes another library's passage, so the ordinary leak test above
  // is not a test of the join. The trigger is disabled to manufacture the one
  // row the join exists for: a passage whose ownerId disagrees with its
  // document's.
  it('REGRESSION: a passage whose ownerId disagrees with its document reaches nobody', async () => {
    const stray = await library('Citestray', [FAITHFUL_525])

    await prisma.$executeRawUnsafe(
      `ALTER TABLE "document_chunks" DISABLE TRIGGER "document_chunks_owner_derived"`
    )
    try {
      await prisma.$executeRawUnsafe(
        `UPDATE "document_chunks" SET "ownerId" = $1::uuid WHERE "documentId" = $2::uuid`,
        own.ownerId,
        stray.sermonId
      )
    } finally {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "document_chunks" ENABLE TRIGGER "document_chunks_owner_derived"`
      )
    }

    // The chunk now claims our library; the join sees its document does not.
    const claimed = await search.citationArm({
      ownerId: own.ownerId,
      citations: ['Ephesians 5:25'],
      queryEmbedding: QUERY,
      candidates: CANDIDATES,
    })
    expect(claimed.map((r: { sermonId: string }) => r.sermonId)).not.toContain(stray.sermonId)

    // Its own library no longer matches the chunk's ownerId.
    const ownLibrary = await search.citationArm({
      ownerId: stray.ownerId,
      citations: ['Ephesians 5:25'],
      queryEmbedding: QUERY,
      candidates: CANDIDATES,
    })
    expect(ownLibrary.map((r: { sermonId: string }) => r.sermonId)).not.toContain(stray.sermonId)

    await prisma.$executeRawUnsafe(
      `DELETE FROM "document_chunks" WHERE "documentId" = $1::uuid`,
      stray.sermonId
    )
  })

  it('returns nothing when the query names no citation', async () => {
    expect(
      await search.citationArm({
        ownerId: own.ownerId,
        citations: [],
        queryEmbedding: QUERY,
        candidates: CANDIDATES,
      })
    ).toEqual([])
  })
})

describe('what the citation arm buys', () => {
  const CANDIDATES = 10

  // The precision the arm exists for, with the other arm's wrong answer
  // asserted beside it. Without this comparison the arm could be a duplicate
  // of the keyword arm and no test would say so.
  it('REGRESSION: matches the verse asked for and not its neighbour', async () => {
    const byCitation = await search.citationArm({
      ownerId: own.ownerId,
      citations: ['Ephesians 5:25'],
      queryEmbedding: QUERY,
      candidates: CANDIDATES,
    })
    const contents = byCitation.map((r: { content: string }) => r.content)
    expect(contents).toContain(FAITHFUL_525)
    expect(contents).not.toContain(FAITHFUL_52)

    // The keyword arm, on the same question, cannot tell them apart: it sees
    // the tokens, and "ephesians" and "5" are in both.
    const byKeyword = await search.keywordArm({
      ownerId: own.ownerId,
      queryText: 'What has been taught on Ephesians 5:25?',
      queryEmbedding: QUERY,
      candidates: CANDIDATES,
    })
    expect(byKeyword.map((r: { content: string }) => r.content)).toContain(FAITHFUL_52)
  })

  it('ranks a passage carrying more of the asked-for citations first', async () => {
    const both = await library('Citeboth', [
      `Ephesians 5:25 says "${EPH_525}" And Ephesians 5:2 says "${EPH_52}"`,
      FAITHFUL_52,
    ])
    const rows = await search.citationArm({
      ownerId: both.ownerId,
      citations: ['Ephesians 5:25', 'Ephesians 5:2'],
      queryEmbedding: QUERY,
      candidates: CANDIDATES,
    })
    expect(rows.length).toBe(2)
    expect(rows[0].content).toContain('Ephesians 5:25')
    expect(rows[0].content).toContain('Ephesians 5:2')
  })

  it('reaches the fused result, and says so', async () => {
    const hits = await search.searchSermons({
      ownerId: own.ownerId,
      queryEmbedding: QUERY,
      queryText: 'What has been taught on Ephesians 5:25?',
      limit: 6,
    })
    const hit = hits.find((h: { content: string }) => h.content.includes('That is the measure'))
    expect(hit).toBeDefined()
    expect(hit.foundBy).toContain('citation')
  })

  // The arm must not fire on a question with no reference in it, or every
  // pastoral message would collect a third query for nothing.
  it('stays out of a question that names no verse', async () => {
    const hits = await search.searchSermons({
      ownerId: own.ownerId,
      queryEmbedding: QUERY,
      queryText: 'my husband and I keep arguing about money',
      limit: 6,
    })
    for (const hit of hits) expect(hit.foundBy).not.toContain('citation')
  })
})

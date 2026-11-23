/**
 * @jest-environment node
 */

/**
 * The tenancy boundary of sermon ingestion.
 *
 * A church's preaching is its own. The product promise is that no church's
 * material is ever pooled, shared, or surfaced to another congregation, and
 * this file is where that promise is actually verified.
 *
 * The important test constructs church B's chunk to be the NEARER vector match
 * to church A's query. A retrieval that leaked across tenancy would rank B
 * first, so returning nothing from B is the whole security property rather
 * than a happy accident of the test data.
 *
 * Runs against myvow_test. DATABASE_URL is repointed before the module under
 * test is required, because search.ts constructs its PrismaClient at import.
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
const { makeIndexable } = require('./helpers/indexable-document')
const search = require('@/lib/sermons/search')
const { ownerForChurch, ownerForInstitution, ownerForIndividual } = require('@/lib/knowledge/owner')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

import { EMBEDDING_DIMENSIONS } from '@/lib/sermons/embedding-config'
const DIMENSIONS = EMBEDDING_DIMENSIONS

/** A unit vector that is 1 in one position and 0 everywhere else. */
function vectorAt(position: number): number[] {
  const v = new Array(DIMENSIONS).fill(0)
  v[position] = 1
  return v
}

function toSqlVector(v: number[]): string {
  return `[${v.join(',')}]`
}

// Church A's content sits on axis 0. Church B's sits on axis 1.
const A_VECTOR = vectorAt(0)
const B_VECTOR = vectorAt(1)

let churchAId: string
let churchBId: string
let ownerAId: string
let ownerBId: string
let aSermonId: string
let bSermonId: string

async function makeChurch(name: string): Promise<string> {
  const church = await prisma.church.create({
    data: { name, slug: `${name.toLowerCase().replace(/\W+/g, '-')}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
    select: { id: true },
  })
  return church.id
}

async function makeSermon(churchId: string, title: string, vector: number[]): Promise<string> {
  // Every sermon belongs to a library. ownerForChurch creates the church's
  // owner on first use, so a fixture needs no separate setup step.
  const ownerId = await ownerForChurch(churchId)

  const sermon = await prisma.knowledgeDocument.create({
    data: {
      churchId,
      ownerId,
      title,
      author: 'Pastor Test',
      sourceType: 'TEXT',
      status: 'READY',
    },
    select: { id: true },
  })
  await makeIndexable(prisma, sermon.id)

  const chunkId = await prisma.documentChunk
    .create({
      data: {
        documentId: sermon.id,
        churchId,
        // The document_chunks_owner_derived trigger would set this from the
        // sermon anyway; supplying it keeps the fixture explicit about which
        // library the passage lands in, which is what this file tests.
        ownerId,
        ordinal: 0,
        content: `${title} — a passage about covenant and restoration.`,
      },
      select: { id: true },
    })
    .then((c: { id: string }) => c.id)

  // Prisma cannot write the vector column, so the embedding goes in raw.
  await prisma.$executeRawUnsafe(
    `UPDATE document_chunks SET embedding = '${toSqlVector(vector)}'::vector WHERE id = '${chunkId}'`
  )

  return sermon.id
}

/**
 * A chunk whose churchId names one church while its owner is another's.
 *
 * Nothing legitimate produces this. It exists to tell the two filters apart:
 * if retrieval still keys on churchId it follows the stale column, and if it
 * keys on ownerId it follows the library. The trigger polices ownerId against
 * the sermon, and deliberately says nothing about churchId, so this row is
 * writable.
 */
async function mislabelChunkChurch(sermonId: string, wrongChurchId: string): Promise<void> {
  await prisma.$executeRawUnsafe(
    `UPDATE "document_chunks" SET "churchId" = $1::uuid WHERE "documentId" = $2::uuid`,
    wrongChurchId,
    sermonId
  )
}

beforeAll(async () => {
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as {
    current_database: string
  }[]
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${rows[0].current_database}".`)
  }

  churchAId = await makeChurch('Alpha Chapel')
  churchBId = await makeChurch('Beta Chapel')

  ownerAId = await ownerForChurch(churchAId)
  ownerBId = await ownerForChurch(churchBId)

  aSermonId = await makeSermon(churchAId, 'Alpha sermon', A_VECTOR)
  bSermonId = await makeSermon(churchBId, 'Beta sermon', B_VECTOR)
}, 60000)

afterAll(async () => {
  await prisma.$disconnect()
})

describe('tenancy', () => {
  // THE test. B's chunk is an exact match for this query and A's is orthogonal
  // to it, so any leak across churches would rank B first and unmistakably.
  it("REGRESSION: never returns another church's chunk, even when it is the nearer match", async () => {
    const hits = await search.searchSermons({
      queryText: '',
      ownerId: ownerAId,
      queryEmbedding: B_VECTOR,
      limit: 10,
    })

    expect(hits.some((h: { sermonId: string }) => h.sermonId === bSermonId)).toBe(false)
    expect(hits.every((h: { sermonId: string }) => h.sermonId === aSermonId)).toBe(true)
  })

  it("returns the church's own chunk for its own query", async () => {
    const hits = await search.searchSermons({
      queryText: '',
      ownerId: ownerAId,
      queryEmbedding: A_VECTOR,
      limit: 10,
    })

    expect(hits.length).toBeGreaterThan(0)
    expect(hits[0].sermonId).toBe(aSermonId)
    expect(hits[0].sermonTitle).toBe('Alpha sermon')
    expect(hits[0].similarity).toBeGreaterThan(0.9)
  })

  it('returns nothing for a church that has ingested nothing', async () => {
    const emptyChurchId = await makeChurch('Empty Chapel')
    const hits = await search.searchSermons({
      queryText: '',
      ownerId: await ownerForChurch(emptyChurchId),
      queryEmbedding: A_VECTOR,
      limit: 10,
    })
    expect(hits).toEqual([])
  })
})

describe('visibility gating', () => {
  // A half-embedded sermon must be invisible rather than partially
  // retrievable: answering from three chunks of a twelve-chunk sermon is worse
  // than not answering from it at all.
  it('REGRESSION: excludes a sermon that is not READY', async () => {
    await prisma.knowledgeDocument.update({ where: { id: aSermonId }, data: { status: 'EMBEDDING' } })
    try {
      const hits = await search.searchSermons({
        queryText: '',
        ownerId: ownerAId,
        queryEmbedding: A_VECTOR,
        limit: 10,
      })
      expect(hits.some((h: { sermonId: string }) => h.sermonId === aSermonId)).toBe(false)
    } finally {
      await prisma.knowledgeDocument.update({ where: { id: aSermonId }, data: { status: 'READY' } })
    }
  })

  // A taken-down sermon is unreachable from the moment of takedown, even in
  // the window before its chunks are purged.
  it('REGRESSION: excludes a taken-down sermon', async () => {
    await prisma.knowledgeDocument.update({
      where: { id: aSermonId },
      data: { status: 'TAKEN_DOWN', takedownAt: new Date() },
    })
    try {
      const hits = await search.searchSermons({
        queryText: '',
        ownerId: ownerAId,
        queryEmbedding: A_VECTOR,
        limit: 10,
      })
      expect(hits.some((h: { sermonId: string }) => h.sermonId === aSermonId)).toBe(false)
    } finally {
      await prisma.knowledgeDocument.update({
        where: { id: aSermonId },
        data: { status: 'READY', takedownAt: null },
      })
    }
  })
})

describe('input guards', () => {
  it('rejects a wrong-width embedding rather than querying with it', async () => {
    await expect(
      search.searchSermons({ ownerId: ownerAId, queryEmbedding: [0.1, 0.2], queryText: '', limit: 5 })
    ).rejects.toThrow(new RegExp(String(EMBEDDING_DIMENSIONS)))
  })

  it('caps the limit so one query cannot pull the whole corpus', async () => {
    const hits = await search.searchSermons({
      queryText: '',
      ownerId: ownerAId,
      queryEmbedding: A_VECTOR,
      limit: 5000,
    })
    expect(hits.length).toBeLessThanOrEqual(50)
  })
})

// Marks this file a module rather than a global script, so its top-level
// names do not collide with the other integration suites under tsc.
export {}

/**
 * Tenancy, expressed as the library rather than the congregation.
 *
 * Task 4 moves the filter from churchId to ownerId. These cases are written to
 * fail against a churchId filter and pass against an ownerId one, so they
 * describe the move rather than merely surviving it.
 */
describe('owner tenancy', () => {
  it("REGRESSION: never returns another library's chunk, even when it is the nearer match", async () => {
    const hits = await search.searchSermons({ ownerId: ownerAId, queryEmbedding: B_VECTOR, queryText: '' })

    for (const hit of hits) expect(hit.sermonId).not.toBe(bSermonId)
  })

  it("returns the library's own chunk for its own query", async () => {
    const hits = await search.searchSermons({ ownerId: ownerAId, queryEmbedding: A_VECTOR, queryText: '' })

    expect(hits.map((h: { sermonId: string }) => h.sermonId)).toContain(aSermonId)
  })

  // The query is raw SQL, so tsc cannot see the column names inside it. When
  // `preacher` was renamed to `author`, the SELECT still named the old column
  // and every retrieval would have thrown at runtime with nothing in the type
  // system to notice. Asserting the attribution actually arrives is what
  // closes that gap, and it is the field grounding quotes a passage by.
  it('REGRESSION: carries the attribution back, which only running the query proves', async () => {
    const hits = await search.searchSermons({ ownerId: ownerAId, queryEmbedding: A_VECTOR, queryText: '' })

    const hit = hits.find((h: { sermonId: string }) => h.sermonId === aSermonId)
    expect(hit).toBeDefined()
    expect(hit.author).toBe('Pastor Test')
    expect(hit.sermonTitle).toBe('Alpha sermon')
  })

  // An institution and an individual own no sermons here. A filter that leaked
  // would hand them somebody else's, which is the shape of the bug that
  // matters once libraries stop being churches.
  it('REGRESSION: an institution library with nothing in it stays empty', async () => {
    const institution = await prisma.institution.create({
      data: { name: `Inst ${Date.now()}`, slug: `in-${Date.now()}`, institutionKind: 'SEMINARY' },
      select: { id: true },
    })
    const ownerId = await ownerForInstitution(institution.id)

    expect(await search.searchSermons({ ownerId, queryEmbedding: A_VECTOR, queryText: '' })).toEqual([])
  })

  it('REGRESSION: an individual library with nothing in it stays empty', async () => {
    const user = await prisma.user.create({
      data: { email: `${Date.now()}@example.test`, firstName: 'Lone', lastName: 'Reader' },
      select: { id: true },
    })
    const ownerId = await ownerForIndividual(user.id)

    expect(await search.searchSermons({ ownerId, queryEmbedding: A_VECTOR, queryText: '' })).toEqual([])
  })

  // The case that tells the two filters apart. The chunk's churchId is made to
  // name church B while its owner remains church A's library. Retrieval must
  // follow the library.
  it('REGRESSION: follows ownerId, not a stale churchId', async () => {
    await mislabelChunkChurch(aSermonId, churchBId)

    const hits = await search.searchSermons({ ownerId: ownerAId, queryEmbedding: A_VECTOR, queryText: '' })
    expect(hits.map((h: { sermonId: string }) => h.sermonId)).toContain(aSermonId)

    const bHits = await search.searchSermons({ ownerId: ownerBId, queryEmbedding: A_VECTOR, queryText: '' })
    expect(bHits.map((h: { sermonId: string }) => h.sermonId)).not.toContain(aSermonId)
  })
})

/**
 * The redundancy, proved load-bearing.
 *
 * searchSermons filters document_chunks.ownerId AND re-checks sermons.ownerId in
 * the join. Either alone excludes another library's passage, so removing one
 * and watching the ordinary leak tests is not a test of the second -- they
 * pass, which is how this redundancy hid its own untestedness until it was
 * mutated.
 *
 * The join exists for one case: the denormalised column written wrong. The
 * document_chunks_owner_derived trigger makes that unreachable through any
 * normal path, so the trigger is disabled here to manufacture exactly the row
 * it prevents. That is the point -- the join is the backstop for the day the
 * trigger is dropped, altered, or bypassed by a superuser restore.
 *
 * A corrupted row must be reachable from NO library: not the one its chunk
 * claims, and not the one its sermon belongs to.
 */
describe('denormalisation backstop', () => {
  it('REGRESSION: a chunk whose ownerId disagrees with its sermon reaches nobody', async () => {
    const churchCId = await makeChurch('Gamma Chapel')
    const ownerCId = await ownerForChurch(churchCId)
    const cSermonId = await makeSermon(churchCId, 'Gamma sermon', vectorAt(2))

    // Manufacture the row the trigger exists to prevent: sermon C's passage,
    // labelled as belonging to church B's library.
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "document_chunks" DISABLE TRIGGER "document_chunks_owner_derived"`
    )
    try {
      await prisma.$executeRawUnsafe(
        `UPDATE "document_chunks" SET "ownerId" = $1::uuid WHERE "documentId" = $2::uuid`,
        ownerBId,
        cSermonId
      )
    } finally {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "document_chunks" ENABLE TRIGGER "document_chunks_owner_derived"`
      )
    }

    // Church B must not receive it: the chunk claims B, but the join sees that
    // its sermon belongs to C. This is the assertion the join alone carries.
    const bHits = await search.searchSermons({ ownerId: ownerBId, queryEmbedding: vectorAt(2), queryText: '' })
    expect(bHits.map((h: { sermonId: string }) => h.sermonId)).not.toContain(cSermonId)

    // Church C must not receive it either: the chunk no longer claims C. This
    // is the assertion the WHERE clause alone carries.
    const cHits = await search.searchSermons({ ownerId: ownerCId, queryEmbedding: vectorAt(2), queryText: '' })
    expect(cHits.map((h: { sermonId: string }) => h.sermonId)).not.toContain(cSermonId)

    // Leave no corrupted row behind: this database is shared with the other
    // integration suites, and one of them asserts the invariant this test
    // breaks on purpose.
    await prisma.$executeRawUnsafe(
      `DELETE FROM "document_chunks" WHERE "documentId" = $1::uuid`,
      cSermonId
    )
  })
})

/**
 * Adds extra passages to a document, each with its own embedding and content.
 *
 * Used to build a library wider than one arm's candidate window, which is the
 * only way to show that the keyword arm contributes something the vector arm
 * could not have returned. In a library of two passages the vector arm returns
 * both whatever the query is, so a fused result containing the right one
 * proves nothing.
 */
async function addChunks(
  sermonId: string,
  churchId: string,
  ownerId: string,
  chunks: Array<{ ordinal: number; content: string; vector: number[] }>
): Promise<void> {
  for (const c of chunks) {
    const row = await prisma.documentChunk.create({
      data: { documentId: sermonId, churchId, ownerId, ordinal: c.ordinal, content: c.content },
      select: { id: true },
    })
    await prisma.$executeRawUnsafe(
      `UPDATE document_chunks SET embedding = '${toSqlVector(c.vector)}'::vector WHERE id = '${row.id}'`
    )
  }
}

/**
 * The keyword arm, leak-tested on its own before anything is fused.
 *
 * A second retrieval path is a second chance to leak, and a fused result that
 * happens not to leak says nothing about whether one of its inputs did -- the
 * other arm's correct output would hide it. So every tenancy and visibility
 * property the vector arm has is asserted again here, against this arm alone.
 *
 * The leak test is built the same way as the vector one: church B's passage is
 * made the ONLY possible keyword match for the query, so a leak would be the
 * single result rather than something buried in a list.
 */
describe('keyword arm tenancy', () => {
  const CANDIDATES = 10

  it("REGRESSION: never returns another library's passage, even as the only keyword match", async () => {
    // "Beta" appears in church B's passage and nowhere in church A's.
    const rows = await search.keywordArm({
      ownerId: ownerAId,
      queryText: 'Beta',
      queryEmbedding: A_VECTOR,
      candidates: CANDIDATES,
    })
    expect(rows.map((r: { sermonId: string }) => r.sermonId)).not.toContain(bSermonId)
    expect(rows).toEqual([])
  })

  it("returns the library's own passage for a word in it", async () => {
    const rows = await search.keywordArm({
      ownerId: ownerAId,
      queryText: 'Alpha',
      queryEmbedding: A_VECTOR,
      candidates: CANDIDATES,
    })
    expect(rows.map((r: { sermonId: string }) => r.sermonId)).toContain(aSermonId)
  })

  it('finds nothing for a library that has ingested nothing', async () => {
    const emptyChurchId = await makeChurch('Keyword Empty Chapel')
    const rows = await search.keywordArm({
      ownerId: await ownerForChurch(emptyChurchId),
      queryText: 'covenant',
      queryEmbedding: A_VECTOR,
      candidates: CANDIDATES,
    })
    expect(rows).toEqual([])
  })

  // The same gating as the vector arm, asserted separately: a second query is
  // where a WHERE clause gets forgotten.
  it('REGRESSION: excludes a document that is not READY', async () => {
    await prisma.knowledgeDocument.update({
      where: { id: aSermonId },
      data: { status: 'EMBEDDING' },
    })
    try {
      const rows = await search.keywordArm({
        ownerId: ownerAId,
        queryText: 'Alpha',
        queryEmbedding: A_VECTOR,
        candidates: CANDIDATES,
      })
      expect(rows).toEqual([])
    } finally {
      await prisma.knowledgeDocument.update({
        where: { id: aSermonId },
        data: { status: 'READY' },
      })
    }
  })

  it('REGRESSION: excludes a taken-down document', async () => {
    await prisma.knowledgeDocument.update({
      where: { id: aSermonId },
      data: { status: 'TAKEN_DOWN', takedownAt: new Date() },
    })
    try {
      const rows = await search.keywordArm({
        ownerId: ownerAId,
        queryText: 'Alpha',
        queryEmbedding: A_VECTOR,
        candidates: CANDIDATES,
      })
      expect(rows).toEqual([])
    } finally {
      await prisma.knowledgeDocument.update({
        where: { id: aSermonId },
        data: { status: 'READY', takedownAt: null },
      })
    }
  })

  // The redundant filter, proved load-bearing for this arm too. The trigger is
  // disabled to manufacture the row it exists to prevent: a passage whose
  // ownerId disagrees with its document's.
  it('REGRESSION: a passage whose ownerId disagrees with its document reaches nobody', async () => {
    const churchId = await makeChurch('Keyword Delta Chapel')
    const ownerId = await ownerForChurch(churchId)
    const sermonId = await makeSermon(churchId, 'Delta keyword sermon', vectorAt(3))

    await prisma.$executeRawUnsafe(
      `ALTER TABLE "document_chunks" DISABLE TRIGGER "document_chunks_owner_derived"`
    )
    try {
      await prisma.$executeRawUnsafe(
        `UPDATE "document_chunks" SET "ownerId" = $1::uuid WHERE "documentId" = $2::uuid`,
        ownerBId,
        sermonId
      )
    } finally {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "document_chunks" ENABLE TRIGGER "document_chunks_owner_derived"`
      )
    }

    // The chunk claims B; the join sees its document belongs to Delta.
    const bRows = await search.keywordArm({
      ownerId: ownerBId,
      queryText: 'Delta',
      queryEmbedding: vectorAt(3),
      candidates: CANDIDATES,
    })
    expect(bRows.map((r: { sermonId: string }) => r.sermonId)).not.toContain(sermonId)

    // Delta's own library no longer matches the chunk's ownerId.
    const ownRows = await search.keywordArm({
      ownerId,
      queryText: 'Delta',
      queryEmbedding: vectorAt(3),
      candidates: CANDIDATES,
    })
    expect(ownRows.map((r: { sermonId: string }) => r.sermonId)).not.toContain(sermonId)

    await prisma.$executeRawUnsafe(
      `DELETE FROM "document_chunks" WHERE "documentId" = $1::uuid`,
      sermonId
    )
  })

  // websearch_to_tsquery is used rather than to_tsquery precisely because a
  // member's question is prose. to_tsquery raises a syntax error on an
  // ampersand or an unbalanced bracket, which would turn an ordinary question
  // into a 500 at the one point a member is asking for help.
  it('REGRESSION: survives punctuation that would make to_tsquery raise', async () => {
    for (const text of [
      'What about 1 Cor 13:4 & 5?',
      'he said "covenant" (and then left',
      '!!! ??? &&& |||',
      "it's: <not> [valid] tsquery!",
    ]) {
      const rows = await search.keywordArm({
        ownerId: ownerAId,
        queryText: text,
        queryEmbedding: A_VECTOR,
        candidates: CANDIDATES,
      })
      expect(Array.isArray(rows)).toBe(true)
    }
  })

  // The decision that makes this arm work at all, and the one most likely to
  // be undone by someone reaching for the obvious function.
  // websearch_to_tsquery and plainto_tsquery both join terms with AND, which
  // turns a member's forty-word message into a demand for all forty words in
  // one passage. It matches nothing, the arm contributes nothing, and nothing
  // looks broken because the vector arm still answers. That is how it was
  // built first, and only a fixture whose wording did not all appear in one
  // passage caught it.
  it('REGRESSION: matches any of the query terms, not all of them', async () => {
    // "Alpha" is in church A's passage. None of the other words are anywhere.
    const rows = await search.keywordArm({
      ownerId: ownerAId,
      queryText: 'Alpha zebra umbrella saxophone quarantine',
      queryEmbedding: A_VECTOR,
      candidates: CANDIDATES,
    })
    expect(rows.map((r: { sermonId: string }) => r.sermonId)).toContain(aSermonId)
  })

  // A long question is the normal input from the chat route, so it is the case
  // the arm has to survive rather than an edge one.
  it('REGRESSION: a long question still reaches a passage sharing a word with it', async () => {
    const rows = await search.keywordArm({
      ownerId: ownerAId,
      queryText:
        'My husband and I have been arguing for months about money and the children ' +
        'and I do not know whether our covenant can survive another year of this',
      queryEmbedding: A_VECTOR,
      candidates: CANDIDATES,
    })
    expect(rows.map((r: { sermonId: string }) => r.sermonId)).toContain(aSermonId)
  })

  // Every lexeme reaching to_tsquery comes out of to_tsvector, so the parser
  // never sees raw text; a query of nothing but stopwords yields no lexemes at
  // all, which must match nothing rather than raise.
  it('matches nothing, without raising, for a query of only stopwords', async () => {
    for (const text of ['the and of', 'a an the', 'is it to be']) {
      const rows = await search.keywordArm({
        ownerId: ownerAId,
        queryText: text,
        queryEmbedding: A_VECTOR,
        candidates: CANDIDATES,
      })
      expect(rows).toEqual([])
    }
  })

  // A chunk mid-ingest has no embedding yet. Both arms require one, so a
  // document becomes retrievable at a single moment rather than by word first
  // and by meaning a minute later, which would make results depend on how far
  // a background job had got.
  it('REGRESSION: a passage with no embedding is in neither arm', async () => {
    const churchId = await makeChurch('Keyword Unembedded Chapel')
    const ownerId = await ownerForChurch(churchId)
    const sermon = await prisma.knowledgeDocument.create({
      data: {
        churchId,
        ownerId,
        title: 'Unembedded sermon',
        author: 'Pastor Test',
        sourceType: 'TEXT',
        status: 'READY',
      },
      select: { id: true },
    })
    await makeIndexable(prisma, sermon.id)
    await prisma.documentChunk.create({
      data: {
        documentId: sermon.id,
        churchId,
        ownerId,
        ordinal: 0,
        content: 'Unembedded passage mentioning zarephath.',
      },
    })

    const keyword = await search.keywordArm({
      ownerId,
      queryText: 'zarephath',
      queryEmbedding: A_VECTOR,
      candidates: CANDIDATES,
    })
    expect(keyword).toEqual([])

    const vector = await search.vectorArm({
      ownerId,
      queryEmbedding: A_VECTOR,
      candidates: CANDIDATES,
    })
    expect(vector).toEqual([])
  })
})

/**
 * What hybrid retrieval buys, demonstrated rather than assumed.
 *
 * The library here is deliberately wider than one arm's candidate window: 20
 * passages, with the one carrying the distinctive phrase placed at the far end
 * of the vector space. The vector arm's LIMIT therefore cannot reach it, so a
 * fused result that contains it can only have got it from the keyword arm.
 */
describe('hybrid retrieval', () => {
  let wideOwnerId: string
  let wideSermonId: string
  const PHRASE = 'zarephath widow'

  beforeAll(async () => {
    const churchId = await makeChurch('Wide Chapel')
    wideOwnerId = await ownerForChurch(churchId)
    wideSermonId = await makeSermon(churchId, 'Wide sermon', vectorAt(10))

    // Nineteen passages clustered on the query's own axis, plus one carrying
    // the phrase, orthogonal to it.
    const filler = Array.from({ length: 19 }, (_, i) => ({
      ordinal: i + 1,
      content: `Filler passage ${i + 1} about covenant and restoration.`,
      vector: vectorAt(10),
    }))
    await addChunks(wideSermonId, churchId, wideOwnerId, [
      ...filler,
      { ordinal: 100, content: `The ${PHRASE} gave her last meal away.`, vector: vectorAt(200) },
    ])
  }, 60000)

  it('REGRESSION: surfaces a passage the vector arm could not have reached', async () => {
    // First, the premise: the vector arm's window really does miss it.
    const vector = await search.vectorArm({
      ownerId: wideOwnerId,
      queryEmbedding: vectorAt(10),
      candidates: 18,
    })
    expect(vector.map((r: { content: string }) => r.content).join(' ')).not.toContain(PHRASE)

    // Then the result: fused retrieval has it, so the keyword arm supplied it.
    const hits = await search.searchSermons({
      ownerId: wideOwnerId,
      queryEmbedding: vectorAt(10),
      queryText: PHRASE,
      limit: 6,
    })
    const found = hits.find((h: { content: string }) => h.content.includes(PHRASE))
    expect(found).toBeDefined()
    expect(found.foundBy).toContain('keyword')
  })

  it('marks a passage both arms found as found by both', async () => {
    const hits = await search.searchSermons({
      ownerId: wideOwnerId,
      queryEmbedding: vectorAt(10),
      queryText: 'covenant restoration',
      limit: 6,
    })
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.some((h: { foundBy: string[] }) => h.foundBy.length === 2)).toBe(true)
  })

  // Fusion widens the candidate pool, not what reaches a prompt. A wider pool
  // is a performance decision; the number of passages a model is handed is a
  // cost and a prompt-crowding decision, and it does not move.
  it('REGRESSION: fusion widens candidates and never the returned count', async () => {
    const hits = await search.searchSermons({
      ownerId: wideOwnerId,
      queryEmbedding: vectorAt(10),
      queryText: 'covenant restoration passage filler',
      limit: 4,
    })
    expect(hits.length).toBeLessThanOrEqual(4)

    const capped = await search.searchSermons({
      ownerId: wideOwnerId,
      queryEmbedding: vectorAt(10),
      queryText: 'covenant restoration passage filler',
      limit: 5000,
    })
    expect(capped.length).toBeLessThanOrEqual(search.MAX_SEARCH_LIMIT)
  })

  // An empty query text is a decision, not an omission, and it must leave
  // vector-only retrieval working exactly as before.
  it('still answers from the vector arm alone when there is no query text', async () => {
    const hits = await search.searchSermons({
      ownerId: wideOwnerId,
      queryEmbedding: vectorAt(10),
      queryText: '',
      limit: 6,
    })
    expect(hits.length).toBeGreaterThan(0)
    for (const hit of hits) expect(hit.foundBy).toEqual(['vector'])
  })

  // Every hit carries a similarity, including one only the keyword arm found,
  // because both arms require a stored embedding and compute it the same way.
  it('reports a similarity for a keyword-only hit, not a zero or a null', async () => {
    const hits = await search.searchSermons({
      ownerId: wideOwnerId,
      queryEmbedding: vectorAt(10),
      queryText: PHRASE,
      limit: 6,
    })
    const found = hits.find((h: { content: string }) => h.content.includes(PHRASE))
    expect(typeof found.similarity).toBe('number')
    expect(Number.isFinite(found.similarity)).toBe(true)
  })
})

/**
 * A unit vector at `radians` from the query axis, in one fixed plane.
 *
 * Cosine similarity to `vectorAt(AXIS)` is then exactly cos(radians), so a
 * fixture can place a passage at a chosen vector rank instead of hoping the
 * embeddings happen to order the way the test assumes.
 */
const PLANE_AXIS = 20
function vectorAtAngle(radians: number): number[] {
  const v = new Array(DIMENSIONS).fill(0)
  v[PLANE_AXIS] = Math.cos(radians)
  v[PLANE_AXIS + 1] = Math.sin(radians)
  return v
}

/**
 * Why each arm fetches more candidates than the search returns.
 *
 * Without the extra width, fusion can only reorder what each arm already put
 * in its top `limit` -- which means a passage both arms rank moderately never
 * gets the chance to beat a passage one arm ranked first and the other never
 * saw. Agreement between a semantic and a lexical match is the better
 * evidence, and the widening is what lets it win.
 *
 * The fixture places one passage (X) outside each arm's top `limit` and inside
 * each arm's widened window, with the arms' own leaders disjoint so nothing
 * else collects two contributions. The ranks that makes necessary are asserted
 * as premises rather than assumed: if the fixture ever stops producing them,
 * those assertions fail loudly instead of the conclusion passing for the
 * wrong reason.
 */
describe('candidate width', () => {
  let ownerId: string
  let xChunkContent: string
  const LIMIT = 3
  const WIDENED = LIMIT * 3 // CANDIDATE_MULTIPLIER
  const TERM = 'zarephath'

  beforeAll(async () => {
    const churchId = await makeChurch('Width Chapel')
    ownerId = await ownerForChurch(churchId)
    const sermonId = await makeSermon(churchId, 'Width sermon', vectorAtAngle(0.01))

    xChunkContent = `A passage mentioning ${TERM} once.`

    // Nearer than X and carrying none of the search term: these take the
    // vector arm's first three places.
    const nearer = [0.02, 0.03].map((angle, i) => ({
      ordinal: i + 1,
      content: `Covenant passage ${i + 1} about restoration.`,
      vector: vectorAtAngle(angle),
    }))

    // X: fourth by vector, and -- because every K below repeats the term --
    // fifth by keyword.
    const x = { ordinal: 10, content: xChunkContent, vector: vectorAtAngle(0.1) }

    // Between X and the K passages, so the K passages fall outside the
    // vector arm's widened window and collect one contribution each.
    const between = [0.2, 0.3, 0.4, 0.5, 0.6].map((angle, i) => ({
      ordinal: 20 + i,
      content: `Filler passage ${i + 1} about covenant.`,
      vector: vectorAtAngle(angle),
    }))

    // Far from the query by vector, and the keyword arm's leaders by term
    // frequency.
    const keywordLeaders = [0, 1, 2, 3].map((i) => ({
      ordinal: 30 + i,
      content: `${`${TERM} `.repeat(6)}and the widow of that town.`,
      vector: vectorAtAngle(1.4),
    }))

    await addChunks(sermonId, churchId, ownerId, [...nearer, x, ...between, ...keywordLeaders])
  }, 60000)

  it('places X outside each arm top-limit and inside each widened window', async () => {
    const narrowVector = await search.vectorArm({ ownerId, queryEmbedding: vectorAt(PLANE_AXIS), candidates: LIMIT })
    const narrowKeyword = await search.keywordArm({
      ownerId,
      queryText: TERM,
      queryEmbedding: vectorAt(PLANE_AXIS),
      candidates: LIMIT,
    })
    expect(narrowVector.map((r: { content: string }) => r.content)).not.toContain(xChunkContent)
    expect(narrowKeyword.map((r: { content: string }) => r.content)).not.toContain(xChunkContent)

    const wideVector = await search.vectorArm({ ownerId, queryEmbedding: vectorAt(PLANE_AXIS), candidates: WIDENED })
    const wideKeyword = await search.keywordArm({
      ownerId,
      queryText: TERM,
      queryEmbedding: vectorAt(PLANE_AXIS),
      candidates: WIDENED,
    })
    expect(wideVector.map((r: { content: string }) => r.content)).toContain(xChunkContent)
    expect(wideKeyword.map((r: { content: string }) => r.content)).toContain(xChunkContent)
  })

  it('REGRESSION: a passage both arms rank moderately beats either arms leader', async () => {
    const hits = await search.searchSermons({
      ownerId,
      queryEmbedding: vectorAt(PLANE_AXIS),
      queryText: TERM,
      limit: LIMIT,
    })
    expect(hits[0].content).toBe(xChunkContent)
    expect(hits[0].foundBy).toEqual(['vector', 'keyword'])
  })
})

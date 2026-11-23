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
      ownerId: ownerAId,
      queryEmbedding: B_VECTOR,
      limit: 10,
    })

    expect(hits.some((h: { sermonId: string }) => h.sermonId === bSermonId)).toBe(false)
    expect(hits.every((h: { sermonId: string }) => h.sermonId === aSermonId)).toBe(true)
  })

  it("returns the church's own chunk for its own query", async () => {
    const hits = await search.searchSermons({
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
      search.searchSermons({ ownerId: ownerAId, queryEmbedding: [0.1, 0.2], limit: 5 })
    ).rejects.toThrow(new RegExp(String(EMBEDDING_DIMENSIONS)))
  })

  it('caps the limit so one query cannot pull the whole corpus', async () => {
    const hits = await search.searchSermons({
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
    const hits = await search.searchSermons({ ownerId: ownerAId, queryEmbedding: B_VECTOR })

    for (const hit of hits) expect(hit.sermonId).not.toBe(bSermonId)
  })

  it("returns the library's own chunk for its own query", async () => {
    const hits = await search.searchSermons({ ownerId: ownerAId, queryEmbedding: A_VECTOR })

    expect(hits.map((h: { sermonId: string }) => h.sermonId)).toContain(aSermonId)
  })

  // The query is raw SQL, so tsc cannot see the column names inside it. When
  // `preacher` was renamed to `author`, the SELECT still named the old column
  // and every retrieval would have thrown at runtime with nothing in the type
  // system to notice. Asserting the attribution actually arrives is what
  // closes that gap, and it is the field grounding quotes a passage by.
  it('REGRESSION: carries the attribution back, which only running the query proves', async () => {
    const hits = await search.searchSermons({ ownerId: ownerAId, queryEmbedding: A_VECTOR })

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

    expect(await search.searchSermons({ ownerId, queryEmbedding: A_VECTOR })).toEqual([])
  })

  it('REGRESSION: an individual library with nothing in it stays empty', async () => {
    const user = await prisma.user.create({
      data: { email: `${Date.now()}@example.test`, firstName: 'Lone', lastName: 'Reader' },
      select: { id: true },
    })
    const ownerId = await ownerForIndividual(user.id)

    expect(await search.searchSermons({ ownerId, queryEmbedding: A_VECTOR })).toEqual([])
  })

  // The case that tells the two filters apart. The chunk's churchId is made to
  // name church B while its owner remains church A's library. Retrieval must
  // follow the library.
  it('REGRESSION: follows ownerId, not a stale churchId', async () => {
    await mislabelChunkChurch(aSermonId, churchBId)

    const hits = await search.searchSermons({ ownerId: ownerAId, queryEmbedding: A_VECTOR })
    expect(hits.map((h: { sermonId: string }) => h.sermonId)).toContain(aSermonId)

    const bHits = await search.searchSermons({ ownerId: ownerBId, queryEmbedding: A_VECTOR })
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
    const bHits = await search.searchSermons({ ownerId: ownerBId, queryEmbedding: vectorAt(2) })
    expect(bHits.map((h: { sermonId: string }) => h.sermonId)).not.toContain(cSermonId)

    // Church C must not receive it either: the chunk no longer claims C. This
    // is the assertion the WHERE clause alone carries.
    const cHits = await search.searchSermons({ ownerId: ownerCId, queryEmbedding: vectorAt(2) })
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

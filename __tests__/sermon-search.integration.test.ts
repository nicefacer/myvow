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
const search = require('@/lib/sermons/search')
const { ownerForChurch } = require('@/lib/knowledge/owner')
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

  const sermon = await prisma.sermon.create({
    data: {
      churchId,
      ownerId,
      title,
      preacher: 'Pastor Test',
      sourceType: 'TEXT',
      status: 'READY',
    },
    select: { id: true },
  })

  const chunkId = await prisma.sermonChunk
    .create({
      data: {
        sermonId: sermon.id,
        churchId,
        // The sermon_chunks_owner_derived trigger would set this from the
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
    `UPDATE sermon_chunks SET embedding = '${toSqlVector(vector)}'::vector WHERE id = '${chunkId}'`
  )

  return sermon.id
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
      churchId: churchAId,
      queryEmbedding: B_VECTOR,
      limit: 10,
    })

    expect(hits.some((h: { sermonId: string }) => h.sermonId === bSermonId)).toBe(false)
    expect(hits.every((h: { sermonId: string }) => h.sermonId === aSermonId)).toBe(true)
  })

  it("returns the church's own chunk for its own query", async () => {
    const hits = await search.searchSermons({
      churchId: churchAId,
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
      churchId: emptyChurchId,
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
    await prisma.sermon.update({ where: { id: aSermonId }, data: { status: 'EMBEDDING' } })
    try {
      const hits = await search.searchSermons({
        churchId: churchAId,
        queryEmbedding: A_VECTOR,
        limit: 10,
      })
      expect(hits.some((h: { sermonId: string }) => h.sermonId === aSermonId)).toBe(false)
    } finally {
      await prisma.sermon.update({ where: { id: aSermonId }, data: { status: 'READY' } })
    }
  })

  // A taken-down sermon is unreachable from the moment of takedown, even in
  // the window before its chunks are purged.
  it('REGRESSION: excludes a taken-down sermon', async () => {
    await prisma.sermon.update({
      where: { id: aSermonId },
      data: { status: 'TAKEN_DOWN', takedownAt: new Date() },
    })
    try {
      const hits = await search.searchSermons({
        churchId: churchAId,
        queryEmbedding: A_VECTOR,
        limit: 10,
      })
      expect(hits.some((h: { sermonId: string }) => h.sermonId === aSermonId)).toBe(false)
    } finally {
      await prisma.sermon.update({
        where: { id: aSermonId },
        data: { status: 'READY', takedownAt: null },
      })
    }
  })
})

describe('input guards', () => {
  it('rejects a wrong-width embedding rather than querying with it', async () => {
    await expect(
      search.searchSermons({ churchId: churchAId, queryEmbedding: [0.1, 0.2], limit: 5 })
    ).rejects.toThrow(new RegExp(String(EMBEDDING_DIMENSIONS)))
  })

  it('caps the limit so one query cannot pull the whole corpus', async () => {
    const hits = await search.searchSermons({
      churchId: churchAId,
      queryEmbedding: A_VECTOR,
      limit: 5000,
    })
    expect(hits.length).toBeLessThanOrEqual(50)
  })
})

// Marks this file a module rather than a global script, so its top-level
// names do not collide with the other integration suites under tsc.
export {}

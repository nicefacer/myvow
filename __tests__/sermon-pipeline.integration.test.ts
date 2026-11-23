/**
 * @jest-environment node
 */

/**
 * The sermon pipeline, end to end, against a real database.
 *
 * Fakes stand in for the model and for blob storage -- both are injected for
 * exactly this reason -- so what is exercised here is the orchestration: the
 * order things happen in, what is written when, and what survives a takedown.
 * That layer is where the escrow bugs lived, and there is no reason to expect
 * this one to be different.
 */
const TEST_DB = 'myvow_test'

function testDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL is not set.')
  const url = new URL(raw)
  url.pathname = `/${TEST_DB}`
  return url.toString()
}

process.env.DATABASE_URL = testDatabaseUrl()

/* eslint-disable @typescript-eslint/no-var-requires */
const { PrismaClient } = require('@prisma/client')
const { makeIndexable } = require('./helpers/indexable-document')
const ingest = require('@/lib/sermons/ingest')
const jobs = require('@/lib/sermons/jobs')
const takedown = require('@/lib/sermons/takedown')
const { buildSermonAttestationTerms } = require('@/lib/sermons/attestation')
const { hashTerms } = require('@/lib/pricing/rosca')
const { decryptFromBytes } = require('@/lib/encryption')
/* eslint-enable @typescript-eslint/no-var-requires */

const prisma = new PrismaClient()

/** Bytes that open like an MP3 (ID3 tag), which createSermon now checks. */
function fakeMp3(tail: string): Buffer {
  return Buffer.concat([Buffer.from('ID3'), Buffer.alloc(16, 0), Buffer.from(tail)])
}

import { EMBEDDING_DIMENSIONS } from '@/lib/sermons/embedding-config'
const DIMENSIONS = EMBEDDING_DIMENSIONS

function fakeAi() {
  const calls = { embedded: 0, transcribed: 0 }
  return {
    calls,
    ai: {
      async embed(texts: string[]) {
        calls.embedded += texts.length
        // Distinct but deterministic, so ordering mistakes would be visible.
        return texts.map((_, i) => {
          const v = new Array(DIMENSIONS).fill(0)
          v[i % DIMENSIONS] = 1
          return v
        })
      },
      async transcribe() {
        calls.transcribed += 1
        return { text: 'A transcribed sermon about covenant faithfulness.', durationSeconds: 120 }
      },
    },
  }
}

function fakeBlob() {
  const stored = new Map<string, Buffer>()
  const deleted: string[] = []
  return {
    stored,
    deleted,
    blob: {
      async putObject(key: string, body: Buffer) {
        stored.set(key, body)
      },
      async getObject(key: string) {
        const b = stored.get(key)
        if (!b) throw new Error(`No such object ${key}`)
        return b
      },
      async deleteObject(key: string) {
        deleted.push(key)
        stored.delete(key)
      },
    },
  }
}

// Shared, deliberately. claimNextJob() is global: a drain loop can pick up a
// job created by an earlier test, and with a per-test blob that job's object
// would be missing. One store for the file keeps every object reachable.
const shared = fakeBlob()
const sharedAi = fakeAi()

/** Runs every queued job to completion with the working fakes. */
/**
 * Approves everything awaiting review, then drains.
 *
 * createSermon leaves a document PENDING_REVIEW -- Task 10 made approval a
 * gate on indexing -- and the embed job defers rather than failing while it
 * waits. These tests are about the pipeline, not the queue, so they stand in
 * for the administrator.
 */
async function approveAll(): Promise<void> {
  const waiting = await prisma.knowledgeDocument.findMany({
    where: { reviewStatus: 'PENDING_REVIEW' },
    select: { id: true },
  })
  for (const doc of waiting) await makeIndexable(prisma, doc.id)
}

async function drainAll(): Promise<void> {
  await approveAll()
  for (let i = 0; i < 50; i += 1) {
    const job = await jobs.claimNextJob()
    if (!job) return
    await jobs.runJob(job, { ai: sharedAi.ai, blob: shared.blob })
  }
  throw new Error('drainAll did not finish within 50 jobs')
}

let churchId: string
let terms: string

function attestation(overrides: Partial<{ acknowledged: boolean; termsHash: string }> = {}) {
  return {
    termsText: terms,
    termsHash: overrides.termsHash ?? hashTerms(terms),
    acknowledged: overrides.acknowledged ?? true,
  }
}

beforeAll(async () => {
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as {
    current_database: string
  }[]
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${rows[0].current_database}".`)
  }

  // The test database is disposable and not reset between runs, so earlier
  // runs leave sermons and queued jobs behind. Those jobs reference blob
  // objects that only existed in that run's in-memory fake, so a drain would
  // fail on them for reasons that have nothing to do with this run.
  await prisma.sermonJob.deleteMany({})
  await prisma.documentChunk.deleteMany({})
  await prisma.documentRightsGrant.deleteMany({})
  await prisma.knowledgeDocument.deleteMany({})

  const church = await prisma.church.create({
    data: { name: 'Pipeline Chapel', slug: `pipeline-${Date.now()}` },
    select: { id: true },
  })
  churchId = church.id
  terms = buildSermonAttestationTerms({ churchName: 'Pipeline Chapel' })
}, 60000)

afterAll(async () => {
  await prisma.$disconnect()
})

async function createText(title: string) {
  return ingest.createSermon({
    churchId,
    attestedByUserId: 'user-1',
    title,
    sourceType: 'TEXT',
    transcript: 'Grace and peace. '.repeat(200),
    attestation: attestation(),
    ipAddress: '127.0.0.1',
    userAgent: 'jest',
    blob: shared.blob,
  })
}

describe('the attestation gate', () => {
  // Without this the whole attestation design is decorative.
  it('REGRESSION: refuses to create a sermon when the box was not ticked', async () => {
    const before = await prisma.knowledgeDocument.count({ where: { churchId } })
    const storedBefore = shared.stored.size

    await expect(
      ingest.createSermon({
        churchId,
        attestedByUserId: 'user-1',
        title: 'Unticked',
        sourceType: 'TEXT',
        transcript: 'Some words.',
        attestation: attestation({ acknowledged: false }),
        ipAddress: null,
        userAgent: null,
        blob: shared.blob,
      })
    ).rejects.toThrow(/rights confirmation/i)

    // Nothing written, nothing uploaded.
    expect(await prisma.knowledgeDocument.count({ where: { churchId } })).toBe(before)
    expect(shared.stored.size).toBe(storedBefore)
  })

  it('REGRESSION: refuses when the terms hash does not match the text', async () => {
    await expect(
      ingest.createSermon({
        churchId,
        attestedByUserId: 'user-1',
        title: 'Tampered',
        sourceType: 'TEXT',
        transcript: 'Some words.',
        attestation: attestation({ termsHash: 'ff'.repeat(32) }),
        ipAddress: null,
        userAgent: null,
        blob: shared.blob,
      })
    ).rejects.toThrow()
  })

  it('stores the attestation alongside the sermon', async () => {
    const { sermonId } = await createText('Attested sermon')

    const row = await prisma.documentRightsGrant.findUnique({ where: { documentId: sermonId } })
    expect(row).not.toBeNull()
    expect(row.grantedByUserId).toBe('user-1')
    expect(row.termsSha256).toBe(hashTerms(terms))
    expect(row.termsVersion).toBeGreaterThanOrEqual(1)
    expect(row.agreedIp).toBe('127.0.0.1')
  })
})

describe('job claiming', () => {
  // The same failure mode as the escrow double payout: a read-then-check lets
  // both workers through, and the sermon is transcribed twice at double the
  // API cost with a duplicated chunk set.
  it('REGRESSION: two workers claim the same job exactly once', async () => {
    // Drain first so exactly one job is queued. With two jobs available two
    // workers correctly claim one each, which is right behaviour and would
    // make this test pass for the wrong reason.
    await drainAll()
    await createText('Contended sermon')
    expect(await prisma.sermonJob.count({ where: { status: 'QUEUED' } })).toBe(1)

    const [a, b] = await Promise.all([jobs.claimNextJob(), jobs.claimNextJob()])
    const claimed = [a, b].filter(Boolean)
    expect(claimed).toHaveLength(1)

    // Leave nothing RUNNING behind: a claimed-but-never-run job would block
    // later drains, which is a test-harness leak rather than a product one.
    await prisma.sermonJob.updateMany({
      where: { status: 'RUNNING' },
      data: { status: 'QUEUED', runAfter: new Date(0) },
    })
  })
})

describe('the text pipeline', () => {
  it('reaches READY with every chunk embedded', async () => {
    const { sermonId } = await createText('Text sermon')
    await drainAll()

    const sermon = await prisma.knowledgeDocument.findUnique({ where: { id: sermonId } })
    expect(sermon.status).toBe('READY')

    const chunks = await prisma.documentChunk.findMany({
      where: { documentId: sermonId },
      orderBy: { ordinal: 'asc' },
    })
    expect(chunks.length).toBeGreaterThan(0)
    // The denormalised tenancy column must be populated, or retrieval filters
    // on it would silently match nothing.
    expect(chunks.every((c: { churchId: string }) => c.churchId === churchId)).toBe(true)
    const ordinals = chunks.map((c: { ordinal: number }) => c.ordinal)
    expect(ordinals).toEqual(ordinals.map((_: number, i: number) => i))

    const withVectors = (await prisma.$queryRawUnsafe(
      `SELECT count(*)::int AS n FROM document_chunks WHERE "documentId" = '${sermonId}' AND embedding IS NOT NULL`
    )) as { n: number }[]
    expect(withVectors[0].n).toBe(chunks.length)
  }, 60000)
})

describe('the audio pipeline', () => {
  it('transcribes, then embeds, then becomes READY', async () => {
    const { sermonId } = await ingest.createSermon({
      churchId,
      attestedByUserId: 'user-1',
      title: 'Audio sermon',
      sourceType: 'AUDIO',
      audio: { buffer: fakeMp3('fake audio bytes'), filename: 'sunday.mp3', mimeType: 'audio/mpeg' },
      attestation: attestation(),
      ipAddress: null,
      userAgent: null,
      blob: shared.blob,
    })

    // The object is uploaded under the church's own prefix, in the layout the
    // Azure pipeline watches, and the row points at exactly that object.
    const row = await prisma.knowledgeDocument.findUnique({ where: { id: sermonId } })
    expect(row.storageKey).toBe(`churches/${churchId}/sermons/${sermonId}/sunday.mp3`)
    expect(shared.stored.has(row.storageKey)).toBe(true)
    expect(row.mimeType).toBe('audio/mpeg')

    const transcribedBefore = sharedAi.calls.transcribed
    await drainAll()

    const sermon = await prisma.knowledgeDocument.findUnique({ where: { id: sermonId } })
    expect(sermon.status).toBe('READY')
    expect(sermon.durationSeconds).toBe(120)
    expect(sharedAi.calls.transcribed).toBeGreaterThan(transcribedBefore)

    // The transcript is stored encrypted, not in the clear.
    expect(sermon.encryptedTranscript).not.toBeNull()
    expect(decryptFromBytes(Buffer.from(sermon.encryptedTranscript))).toContain('covenant')
  }, 60000)
})

describe('takedown', () => {
  // The promise the attestation terms make. A takedown that hides the row but
  // keeps the transcript, chunks and embeddings has not removed the work.
  it('REGRESSION: purges chunks, transcript and object, keeping a tombstone', async () => {
    const { sermonId } = await ingest.createSermon({
      churchId,
      attestedByUserId: 'user-1',
      title: 'To be removed',
      sourceType: 'AUDIO',
      audio: { buffer: fakeMp3('bytes'), filename: 'remove.mp3', mimeType: 'audio/mpeg' },
      attestation: attestation(),
      ipAddress: null,
      userAgent: null,
      blob: shared.blob,
    })

    await drainAll()

    expect(await prisma.documentChunk.count({ where: { documentId: sermonId } })).toBeGreaterThan(0)
    const before = await prisma.knowledgeDocument.findUnique({ where: { id: sermonId } })
    expect(before.encryptedTranscript).not.toBeNull()

    await takedown.takedownSermon({
      sermonId,
      reason: 'Rights holder notice',
      requester: 'agent@example.com',
      blob: shared.blob,
    })

    // Everything derived is gone.
    expect(await prisma.documentChunk.count({ where: { documentId: sermonId } })).toBe(0)
    expect(shared.deleted).toContain(before.storageKey)
    expect(shared.stored.has(before.storageKey)).toBe(false)

    // The tombstone remains.
    const after = await prisma.knowledgeDocument.findUnique({ where: { id: sermonId } })
    expect(after.status).toBe('TAKEN_DOWN')
    expect(after.encryptedTranscript).toBeNull()
    expect(after.keyVersion).toBeNull()
    expect(after.takedownAt).not.toBeNull()
    expect(after.takedownReason).toBe('Rights holder notice')
    expect(after.takedownRequester).toBe('agent@example.com')

    // And the attestation survives -- it is the evidence of who authorised it.
    expect(await prisma.documentRightsGrant.findUnique({ where: { documentId: sermonId } })).not.toBeNull()
  }, 60000)

  it('increments the church strike count, so the repeat-infringer policy is real', async () => {
    const before = await prisma.church.findUnique({
      where: { id: churchId },
      select: { strikeCount: true },
    })
    const after = await takedown.recordInfringementStrike(churchId)
    expect(after).toBe(before.strikeCount + 1)
  })
})

describe('failure handling', () => {
  it('retries with backoff and does not reach READY', async () => {
    // Clear the queue first, so the job claimed below is unambiguously ours.
    await drainAll()
    const { sermonId } = await createText('Failing sermon')

    const failing = {
      async embed() {
        throw new Error('provider unavailable')
      },
      async transcribe() {
        throw new Error('provider unavailable')
      },
    }

    // Approved first: this test is about retry and backoff when the provider
    // fails, and the embed job defers before it reaches the provider while a
    // document is still awaiting review.
    await approveAll()

    const job = await jobs.claimNextJob()
    await expect(jobs.runJob(job, { ai: failing, blob: shared.blob })).rejects.toThrow(
      /provider unavailable/
    )

    const after = await prisma.sermonJob.findUnique({ where: { id: job.id } })
    expect(after.lastError).toContain('provider unavailable')
    // Requeued for a later attempt rather than abandoned.
    expect(after.status).toBe('QUEUED')
    expect(after.runAfter.getTime()).toBeGreaterThan(Date.now())

    const sermon = await prisma.knowledgeDocument.findUnique({ where: { id: sermonId } })
    expect(sermon.status).not.toBe('READY')
  }, 60000)
})

// Marks this file a module rather than a global script, so its top-level
// names do not collide with the other integration suites under tsc.
export {}

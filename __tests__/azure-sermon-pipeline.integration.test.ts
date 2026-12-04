/**
 * @jest-environment node
 */

/**
 * The Azure Functions sermon pipeline, as this app sees it.
 *
 * The Function itself is Python (azure_functions/, tested with pytest). What
 * is exercised here is everything on this side of the webhook, against a real
 * database: who may report, what a report may change, and that no sermon the
 * Function processed becomes searchable before the scripture scan has run.
 * Passages are written the way the Function writes them -- straight into
 * document_chunks.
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
const fs = require('fs')
const path = require('path')
const { randomUUID } = require('crypto')
const { prisma } = require('@/lib/prisma')
const { makeIndexable } = require('./helpers/indexable-document')
const azure = require('@/lib/sermons/azure-pipeline')
const { ownerForChurch } = require('@/lib/knowledge/owner')
const signed = require('@/lib/webhooks/signed-request')
const ingest = require('@/lib/sermons/ingest')
const jobs = require('@/lib/sermons/jobs')
const takedown = require('@/lib/sermons/takedown')
const check = require('@/lib/sermons/scripture-check')
const { buildSermonAttestationTerms } = require('@/lib/sermons/attestation')
const { hashTerms } = require('@/lib/pricing/rosca')
const { decryptFromBytes } = require('@/lib/encryption')
const route = require('@/app/api/webhooks/azure-functions/sermon-ingestion/route')
const cron = require('@/app/api/cron/sermon-jobs/route')
/* eslint-enable @typescript-eslint/no-var-requires */

const SECRET = 'a-test-webhook-secret-that-is-long-enough-0123456789'
import { EMBEDDING_DIMENSIONS } from '@/lib/sermons/embedding-config'
const DIMENSIONS = EMBEDDING_DIMENSIONS
const VECTOR = `[${new Array(DIMENSIONS).fill(0).map((_, i) => (i === 0 ? 1 : 0)).join(',')}]`
const TRANSCRIPT =
  'Marriage is a covenant. Keep choosing each other. Forgive quickly and speak kindly to one another.'
const PASSAGES = ['Marriage is a covenant. Keep choosing each other.', 'Forgive quickly and speak kindly to one another.']

/** Returns no verse for any citation: the scan still runs and records. */
const workingLookup = async () => new Map<string, string>()
const brokenLookup = async () => {
  throw new Error('corpus unavailable')
}

const ENV_KEYS = ['SERMON_AUDIO_PIPELINE', 'AZURE_FUNCTION_WEBHOOK_SECRET'] as const
const savedEnv: Record<string, string | undefined> = {}

function fakeMp3(): Buffer {
  return Buffer.concat([Buffer.from('ID3'), Buffer.alloc(32, 7)])
}

async function makeChurch(name: string): Promise<string> {
  const church = await prisma.church.create({
    data: { name, slug: `${name.toLowerCase().replace(/\W+/g, '-')}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
    select: { id: true },
  })
  return church.id
}

/** An audio sermon as ingestion leaves it in azure-functions mode. */
async function azureSermon(
  churchId: string,
  opts: { status?: string; storageChurchId?: string } = {}
): Promise<string> {
  const id = randomUUID()
  await prisma.knowledgeDocument.create({
    data: {
      id,
      churchId,
      ownerId: await ownerForChurch(churchId),
      title: 'Azure sermon',
      sourceType: 'AUDIO',
      mimeType: 'audio/mpeg',
      storageKey: `churches/${opts.storageChurchId ?? churchId}/sermons/${id}/sunday.mp3`,
      status: opts.status ?? 'PENDING',
    },
  })
  // The Function writes passages for this document, and the indexing trigger
  // refuses anything unreviewed or ungranted. A real upload gets both; this
  // fixture stands in for that.
  await makeIndexable(prisma, id)
  return id
}

/** What db_client.save_chunks_to_db does. */
async function writeChunksLikeTheFunction(
  sermonId: string,
  churchId: string,
  opts: { embed?: boolean } = {}
): Promise<void> {
  for (let i = 0; i < PASSAGES.length; i += 1) {
    const id = randomUUID()
    if (opts.embed === false) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO document_chunks (id, "documentId", "churchId", ordinal, content) VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5)`,
        id, sermonId, churchId, i, PASSAGES[i]
      )
    } else {
      await prisma.$executeRawUnsafe(
        `INSERT INTO document_chunks (id, "documentId", "churchId", ordinal, content, embedding) VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::vector)`,
        id, sermonId, churchId, i, PASSAGES[i], VECTOR
      )
    }
  }
}

function signedRequest(
  body: unknown,
  opts: {
    secret?: string
    timestamp?: number
    nonce?: string
    tamper?: (raw: string) => string
    headers?: Record<string, string>
    omit?: string[]
  } = {}
): Request {
  const raw = typeof body === 'string' ? body : JSON.stringify(body)
  const timestamp = opts.timestamp ?? Math.floor(Date.now() / 1000)
  const nonce = opts.nonce ?? randomUUID().replace(/-/g, '')
  const signature = signed.signWebhookBody({ secret: opts.secret ?? SECRET, timestamp, nonce, body: raw })
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-myvow-timestamp': String(timestamp),
    'x-myvow-nonce': nonce,
    'x-myvow-signature': signature,
    ...(opts.headers ?? {}),
  }
  for (const h of opts.omit ?? []) delete headers[h]
  return new Request('http://localhost/api/webhooks/azure-functions/sermon-ingestion', {
    method: 'POST',
    headers,
    body: opts.tamper ? opts.tamper(raw) : raw,
  })
}

async function statusOf(id: string): Promise<string> {
  const s = await prisma.knowledgeDocument.findUnique({ where: { id }, select: { status: true } })
  return s.status
}

let churchA: string
let churchB: string

beforeAll(async () => {
  const rows = (await prisma.$queryRawUnsafe('SELECT current_database()')) as { current_database: string }[]
  if (rows[0].current_database !== TEST_DB) {
    throw new Error(`Refusing to run: connected to "${rows[0].current_database}".`)
  }
  // Earlier runs leave queued jobs whose fake blobs are gone; claimNextJob is
  // global, so they would be picked up here.
  await prisma.sermonJob.deleteMany({})
  churchA = await makeChurch('Azure Chapel A')
  churchB = await makeChurch('Azure Chapel B')
}, 60000)

beforeEach(() => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k]
  process.env.SERMON_AUDIO_PIPELINE = 'azure-functions'
  process.env.AZURE_FUNCTION_WEBHOOK_SECRET = SECRET
})

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k]
    else process.env[k] = savedEnv[k]
  }
})

afterAll(async () => {
  await prisma.$disconnect()
})

// ---------------------------------------------------------------------------

describe('signature scheme', () => {
  // The same vector is asserted in azure_functions/tests, so the Python
  // signer and this verifier cannot drift apart.
  it('matches the shared test vector', () => {
    const body =
      '{"churchId":"aaaaaaaa-0000-4000-8000-000000000001","sermonId":"bbbbbbbb-0000-4000-8000-000000000002","status":"TRANSCRIBING"}'
    expect(
      signed.signWebhookBody({
        secret: 'test-vector-secret-0123456789abcdef-XYZ',
        timestamp: 1789560000,
        nonce: 'nonce_0123456789abcdef',
        body,
      })
    ).toBe('v1=4624221789c1bcd5762bb85c71c793f6fd85f7568a40d1c801107ce04112537d')
  })
})

describe('webhook authentication', () => {
  it('accepts a correctly signed report', async () => {
    const id = await azureSermon(churchA)
    const res = await route.POST(signedRequest({ churchId: churchA, sermonId: id, status: 'TRANSCRIBING' }))
    expect(res.status).toBe(200)
    expect(await statusOf(id)).toBe('TRANSCRIBING')
  })

  it('REGRESSION: refuses an unsigned request, including the old bearer form', async () => {
    const id = await azureSermon(churchA)
    const body = { churchId: churchA, sermonId: id, status: 'TRANSCRIBING' }
    const bare = await route.POST(
      signedRequest(body, {
        omit: ['x-myvow-timestamp', 'x-myvow-nonce', 'x-myvow-signature'],
        headers: { authorization: `Bearer ${SECRET}` },
      })
    )
    expect(bare.status).toBe(401)
    const noSig = await route.POST(signedRequest(body, { omit: ['x-myvow-signature'] }))
    expect(noSig.status).toBe(401)
    expect(await statusOf(id)).toBe('PENDING')
  })

  it('refuses a wrong signature, another secret, and a body changed after signing', async () => {
    const id = await azureSermon(churchA)
    const body = { churchId: churchA, sermonId: id, status: 'TRANSCRIBING' }
    const wrong = await route.POST(
      signedRequest(body, { headers: { 'x-myvow-signature': `v1=${'0'.repeat(64)}` } })
    )
    expect(wrong.status).toBe(401)
    const other = await route.POST(signedRequest(body, { secret: `${SECRET}-other` }))
    expect(other.status).toBe(401)
    const tampered = await route.POST(
      signedRequest(body, { tamper: (raw) => raw.replace('TRANSCRIBING', 'EMBEDDING') })
    )
    expect(tampered.status).toBe(401)
    expect(await statusOf(id)).toBe('PENDING')
  })

  it('refuses a stale or future-dated request', async () => {
    const id = await azureSermon(churchA)
    const body = { churchId: churchA, sermonId: id, status: 'TRANSCRIBING' }
    const now = Math.floor(Date.now() / 1000)
    for (const timestamp of [now - 301, now + 301, 0]) {
      const res = await route.POST(signedRequest(body, { timestamp }))
      expect(res.status).toBe(401)
    }
    expect(await statusOf(id)).toBe('PENDING')
  })

  it('REGRESSION: refuses a replayed request', async () => {
    const id = await azureSermon(churchA, { status: 'FAILED' })
    const body = { churchId: churchA, sermonId: id, status: 'TRANSCRIBING' }
    const nonce = `replay_${randomUUID().replace(/-/g, '')}`
    const timestamp = Math.floor(Date.now() / 1000)
    const first = await route.POST(signedRequest(body, { nonce, timestamp }))
    expect(first.status).toBe(200)
    // Put it back, so only the replay check can stop the second one.
    await prisma.knowledgeDocument.update({ where: { id }, data: { status: 'FAILED' } })
    const again = await route.POST(signedRequest(body, { nonce, timestamp }))
    expect(again.status).toBe(409)
    expect(await statusOf(id)).toBe('FAILED')
  })

  it('REGRESSION: fails closed when the secret is unset or short', async () => {
    const id = await azureSermon(churchA)
    const body = { churchId: churchA, sermonId: id, status: 'TRANSCRIBING' }
    delete process.env.AZURE_FUNCTION_WEBHOOK_SECRET
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      // The old check compared against `Bearer ${undefined}`.
      const unset = await route.POST(
        signedRequest(body, { secret: 'undefined', headers: { authorization: 'Bearer undefined' } })
      )
      expect(unset.status).toBe(503)
      process.env.AZURE_FUNCTION_WEBHOOK_SECRET = 'Tiny-Secret-9'
      const short = await route.POST(signedRequest(body, { secret: 'Tiny-Secret-9' }))
      expect(short.status).toBe(503)
      // Logged so an operator notices, without the value.
      expect(spy.mock.calls.flat().join(' ')).not.toContain('Tiny-Secret-9')
    } finally {
      spy.mockRestore()
    }
    expect(await statusOf(id)).toBe('PENDING')
  })

  it('refuses a body that is not the schema', async () => {
    const id = await azureSermon(churchA)
    for (const body of [
      { churchId: churchA, sermonId: id, status: 'READY' },
      { churchId: churchA, sermonId: id, status: 'TAKEN_DOWN' },
      { churchId: churchA, sermonId: id, status: 'TRANSCRIBING', extra: 1 },
      { churchId: 'not-a-uuid', sermonId: id, status: 'TRANSCRIBING' },
      'not json',
    ]) {
      const res = await route.POST(signedRequest(body))
      expect(res.status).toBe(400)
    }
    expect(await statusOf(id)).toBe('PENDING')
  })

  it('refuses an oversize body before reading it', async () => {
    const res = await route.POST(
      signedRequest({ x: 1 }, { headers: { 'content-length': String(10 * 1024 * 1024) } })
    )
    expect(res.status).toBe(413)
  })

  it('never echoes internal detail', async () => {
    const res = await route.POST(signedRequest({ churchId: churchA, sermonId: randomUUID(), status: 'CHUNKING' }))
    const text = await res.text()
    expect(text).not.toMatch(/prisma|stack|SELECT|at \w+ \(/i)
  })

  it('refuses every report while the in-app pipeline owns audio', async () => {
    process.env.SERMON_AUDIO_PIPELINE = 'in-app'
    const id = await azureSermon(churchA)
    const res = await route.POST(signedRequest({ churchId: churchA, sermonId: id, status: 'TRANSCRIBING' }))
    expect(res.status).toBe(409)
    expect(await statusOf(id)).toBe('PENDING')
  })
})

describe('church isolation', () => {
  it("REGRESSION: a report naming another church cannot touch this church's sermon", async () => {
    const id = await azureSermon(churchA, { status: 'EMBEDDING' })
    await writeChunksLikeTheFunction(id, churchA)
    const res = await route.POST(
      signedRequest({
        churchId: churchB,
        sermonId: id,
        status: 'READY',
        transcript: TRANSCRIPT,
        durationSeconds: 60,
      })
    )
    // Answered as if the sermon did not exist.
    expect(res.status).toBe(404)
    expect(await statusOf(id)).toBe('EMBEDDING')
    const fail = await route.POST(signedRequest({ churchId: churchB, sermonId: id, status: 'FAILED', error: 'x' }))
    expect(fail.status).toBe(404)
    expect(await statusOf(id)).toBe('EMBEDDING')
  })

  it('REGRESSION: passages written under another church block READY and are removed', async () => {
    const id = await azureSermon(churchA, { status: 'EMBEDDING' })
    await writeChunksLikeTheFunction(id, churchB)
    const out = await azure.applyAzureSermonUpdate(
      { churchId: churchA, sermonId: id, status: 'READY', transcript: TRANSCRIPT, durationSeconds: 60 },
      { lookupVerses: workingLookup }
    )
    expect(out.http).toBe(409)
    expect(await statusOf(id)).toBe('FAILED')
    expect(await prisma.documentChunk.count({ where: { documentId: id } })).toBe(0)
  })

  it("refuses a sermon whose storage key names another church", async () => {
    const id = await azureSermon(churchA, { storageChurchId: churchB })
    const out = await azure.applyAzureSermonUpdate({ churchId: churchA, sermonId: id, status: 'TRANSCRIBING' })
    expect(out.http).toBe(409)
    expect(await statusOf(id)).toBe('PENDING')
  })

  it("in-app transcription refuses a key naming another church, and never reads it", async () => {
    const id = randomUUID()
    await prisma.knowledgeDocument.create({
      data: {
        id,
        churchId: churchA,
        ownerId: await ownerForChurch(churchA),
        title: 'Corrupted key',
        sourceType: 'AUDIO',
        storageKey: `churches/${churchB}/sermons/${id}/other.mp3`,
      },
    })
    const job = await prisma.sermonJob.create({ data: { sermonId: id, kind: 'TRANSCRIBE' } })
    const claimed = await prisma.sermonJob.update({
      where: { id: job.id },
      data: { status: 'RUNNING', attempts: 1 },
    })
    const reads: string[] = []
    const blob = {
      getObject: async (k: string) => {
        reads.push(k)
        return fakeMp3()
      },
      putObject: async () => undefined,
      deleteObject: async () => undefined,
    }
    const ai = {
      embed: async () => [],
      transcribe: async () => ({ text: 'x', durationSeconds: 1 }),
    }
    await expect(jobs.runJob(claimed, { ai, blob })).rejects.toThrow(/does not belong/)
    expect(reads).toEqual([])
    await prisma.sermonJob.deleteMany({ where: { sermonId: id } })
  })

  it("takedown never deletes an object that belongs to another church", async () => {
    const id = randomUUID()
    const foreignKey = `churches/${churchB}/sermons/${id}/other.mp3`
    await prisma.knowledgeDocument.create({
      data: {
        id,
        churchId: churchA,
        ownerId: await ownerForChurch(churchA),
        title: 'Corrupted key',
        sourceType: 'AUDIO',
        storageKey: foreignKey,
      },
    })
    const deleted: string[] = []
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      await takedown.takedownSermon({
        sermonId: id,
        reason: 'test',
        requester: 'test',
        blob: {
          getObject: async () => Buffer.alloc(0),
          putObject: async () => undefined,
          deleteObject: async (k: string) => {
            deleted.push(k)
          },
        },
      })
    } finally {
      spy.mockRestore()
    }
    expect(deleted).toEqual([])
    expect(await statusOf(id)).toBe('TAKEN_DOWN')
  })
})

describe('the scripture scan gates READY', () => {
  it('REGRESSION: READY is refused while the scan cannot run, then granted by the cron', async () => {
    const id = await azureSermon(churchA, { status: 'EMBEDDING' })
    await writeChunksLikeTheFunction(id, churchA)

    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    let out
    try {
      out = await azure.applyAzureSermonUpdate(
        { churchId: churchA, sermonId: id, status: 'READY', transcript: TRANSCRIPT, durationSeconds: 95 },
        { lookupVerses: brokenLookup }
      )
    } finally {
      spy.mockRestore()
    }
    expect(out.http).toBe(202)
    expect(out.body.applied).toBe(false)
    expect(await statusOf(id)).toBe('EMBEDDING')
    // Nothing unchecked is searchable, and the transcript waits encrypted.
    const row = await prisma.knowledgeDocument.findUnique({ where: { id } })
    expect(row.durationSeconds).toBe(95)
    expect(decryptFromBytes(Buffer.from(row.encryptedTranscript))).toBe(TRANSCRIPT)
    expect(
      await prisma.documentChunk.count({ where: { documentId: id, scriptureCheckRevision: null } })
    ).toBe(PASSAGES.length)

    // Still broken: still not READY.
    await azure.finalizePendingAzureSermons({ lookupVerses: brokenLookup })
    expect(await statusOf(id)).toBe('EMBEDDING')

    const swept = await azure.finalizePendingAzureSermons({ lookupVerses: workingLookup })
    expect(swept.promoted).toBeGreaterThanOrEqual(1)
    expect(await statusOf(id)).toBe('READY')
    const chunks = await prisma.documentChunk.findMany({ where: { documentId: id } })
    expect(chunks.every((c: any) => c.scriptureCheckRevision === check.SCRIPTURE_CHECK_REVISION)).toBe(true)
  })

  it('grants READY through the webhook once every passage is checked', async () => {
    const id = await azureSermon(churchA, { status: 'EMBEDDING' })
    await writeChunksLikeTheFunction(id, churchA)
    const res = await route.POST(
      signedRequest({ churchId: churchA, sermonId: id, status: 'READY', transcript: TRANSCRIPT, durationSeconds: null })
    )
    expect(res.status).toBe(200)
    expect(await statusOf(id)).toBe('READY')
    const unchecked = await prisma.documentChunk.count({
      where: { documentId: id, scriptureCheckRevision: null },
    })
    expect(unchecked).toBe(0)
  })

  it('refuses READY before EMBEDDING', async () => {
    for (const status of ['PENDING', 'TRANSCRIBING', 'CHUNKING', 'FAILED']) {
      const id = await azureSermon(churchA, { status })
      await writeChunksLikeTheFunction(id, churchA)
      const out = await azure.applyAzureSermonUpdate(
        { churchId: churchA, sermonId: id, status: 'READY', transcript: TRANSCRIPT, durationSeconds: 1 },
        { lookupVerses: workingLookup }
      )
      expect(out.http).toBe(409)
      expect(await statusOf(id)).toBe(status)
    }
  })

  it('fails a sermon reported READY with no passages, or with a passage never embedded', async () => {
    const none = await azureSermon(churchA, { status: 'EMBEDDING' })
    const a = await azure.applyAzureSermonUpdate(
      { churchId: churchA, sermonId: none, status: 'READY', transcript: TRANSCRIPT, durationSeconds: 1 },
      { lookupVerses: workingLookup }
    )
    expect(a.http).toBe(409)
    expect(await statusOf(none)).toBe('FAILED')

    const unembedded = await azureSermon(churchA, { status: 'EMBEDDING' })
    await writeChunksLikeTheFunction(unembedded, churchA, { embed: false })
    const b = await azure.applyAzureSermonUpdate(
      { churchId: churchA, sermonId: unembedded, status: 'READY', transcript: TRANSCRIPT, durationSeconds: 1 },
      { lookupVerses: workingLookup }
    )
    expect(b.http).toBe(409)
    expect(await statusOf(unembedded)).toBe('FAILED')
  })
})

describe('stalled Azure sermons', () => {
  it('fails a sermon the Function never picked up or stopped reporting on, and leaves the rest', async () => {
    const neverStarted = await azureSermon(churchA, { status: 'PENDING' })
    const stopped = await azureSermon(churchA, { status: 'CHUNKING' })
    const awaitingScan = await azureSermon(churchA, { status: 'EMBEDDING' })
    await writeChunksLikeTheFunction(awaitingScan, churchA)
    await prisma.knowledgeDocument.update({
      where: { id: awaitingScan },
      data: { encryptedTranscript: Buffer.from('x'), keyVersion: 1 },
    })
    const fresh = await azureSermon(churchA, { status: 'TRANSCRIBING' })
    const old = new Date(Date.now() - azure.AZURE_STALL_AFTER_MS - 60_000)
    await prisma.$executeRawUnsafe(
      `UPDATE knowledge_documents SET "updatedAt" = $1 WHERE id = ANY($2::uuid[])`,
      old,
      [neverStarted, stopped, awaitingScan]
    )

    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    let out
    try {
      out = await azure.finalizePendingAzureSermons({ lookupVerses: brokenLookup })
    } finally {
      spy.mockRestore()
    }
    expect(out.stalled).toBeGreaterThanOrEqual(2)
    expect(await statusOf(neverStarted)).toBe('FAILED')
    expect(await statusOf(stopped)).toBe('FAILED')
    expect(await statusOf(awaitingScan)).toBe('EMBEDDING')
    expect(await statusOf(fresh)).toBe('TRANSCRIBING')
    const row = await prisma.knowledgeDocument.findUnique({ where: { id: neverStarted } })
    expect(row.lastError).toMatch(/Event Grid/)
  })

  it('does nothing while the in-app pipeline owns audio', async () => {
    process.env.SERMON_AUDIO_PIPELINE = 'in-app'
    const id = await azureSermon(churchA, { status: 'PENDING' })
    await prisma.$executeRawUnsafe(
      `UPDATE knowledge_documents SET "updatedAt" = $1 WHERE id = $2::uuid`,
      new Date(Date.now() - azure.AZURE_STALL_AFTER_MS - 60_000),
      id
    )
    const out = await azure.finalizePendingAzureSermons({ lookupVerses: workingLookup })
    expect(out.stalled).toBe(0)
    expect(await statusOf(id)).toBe('PENDING')
  })
})

describe('idempotency and ordering', () => {
  it('a repeated or late report after READY changes nothing', async () => {
    const id = await azureSermon(churchA, { status: 'EMBEDDING' })
    await writeChunksLikeTheFunction(id, churchA)
    const ready = { churchId: churchA, sermonId: id, status: 'READY', transcript: TRANSCRIPT, durationSeconds: 1 }
    expect((await azure.applyAzureSermonUpdate(ready, { lookupVerses: workingLookup })).http).toBe(200)
    const again = await azure.applyAzureSermonUpdate(ready, { lookupVerses: workingLookup })
    expect(again).toEqual({ http: 200, body: { status: 'READY', applied: false } })
    for (const late of [
      { churchId: churchA, sermonId: id, status: 'TRANSCRIBING' },
      { churchId: churchA, sermonId: id, status: 'FAILED', error: 'late' },
    ]) {
      const out = await azure.applyAzureSermonUpdate(late)
      expect(out.body.applied).toBe(false)
    }
    expect(await statusOf(id)).toBe('READY')
  })

  it('progress only moves forward; a repeat is a no-op', async () => {
    const id = await azureSermon(churchA, { status: 'CHUNKING' })
    const same = await azure.applyAzureSermonUpdate({ churchId: churchA, sermonId: id, status: 'CHUNKING' })
    expect(same).toEqual({ http: 200, body: { status: 'CHUNKING', applied: false } })
    const back = await azure.applyAzureSermonUpdate({ churchId: churchA, sermonId: id, status: 'TRANSCRIBING' })
    expect(back.http).toBe(409)
    const fwd = await azure.applyAzureSermonUpdate({ churchId: churchA, sermonId: id, status: 'EMBEDDING' })
    expect(fwd.http).toBe(200)
    expect(await statusOf(id)).toBe('EMBEDDING')
  })

  it('a restart after FAILED clears the failed attempt', async () => {
    const id = await azureSermon(churchA, { status: 'EMBEDDING' })
    await writeChunksLikeTheFunction(id, churchA)
    await azure.applyAzureSermonUpdate(
      { churchId: churchA, sermonId: id, status: 'READY', transcript: TRANSCRIPT, durationSeconds: 1 },
      { lookupVerses: brokenLookup }
    )
    await azure.applyAzureSermonUpdate({ churchId: churchA, sermonId: id, status: 'FAILED', error: 'boom' })
    expect(await statusOf(id)).toBe('FAILED')
    const restart = await azure.applyAzureSermonUpdate({ churchId: churchA, sermonId: id, status: 'TRANSCRIBING' })
    expect(restart.http).toBe(200)
    const row = await prisma.knowledgeDocument.findUnique({ where: { id } })
    expect(row.encryptedTranscript).toBeNull()
    expect(row.lastError).toBeNull()
    expect(await prisma.documentChunk.count({ where: { documentId: id } })).toBe(0)
  })

  it('a report for a taken-down sermon removes anything the Function wrote late', async () => {
    const id = await azureSermon(churchA, { status: 'TAKEN_DOWN' })
    await writeChunksLikeTheFunction(id, churchA)
    const out = await azure.applyAzureSermonUpdate(
      { churchId: churchA, sermonId: id, status: 'READY', transcript: TRANSCRIPT, durationSeconds: 1 },
      { lookupVerses: workingLookup }
    )
    expect(out.body.applied).toBe(false)
    expect(await statusOf(id)).toBe('TAKEN_DOWN')
    expect(await prisma.documentChunk.count({ where: { documentId: id } })).toBe(0)
  })

  it('refuses a sermon the in-app pipeline already owns', async () => {
    const id = await azureSermon(churchA)
    await prisma.sermonJob.create({ data: { sermonId: id, kind: 'TRANSCRIBE', status: 'DONE' } })
    const out = await azure.applyAzureSermonUpdate({ churchId: churchA, sermonId: id, status: 'TRANSCRIBING' })
    expect(out.http).toBe(409)
    expect(await statusOf(id)).toBe('PENDING')
    await prisma.sermonJob.deleteMany({ where: { sermonId: id } })
  })
})

describe('ingestion', () => {
  function attestation() {
    const terms = buildSermonAttestationTerms({ churchName: 'Azure Chapel A' })
    return { termsText: terms, termsHash: hashTerms(terms), acknowledged: true }
  }
  function upload(overrides: Record<string, unknown> = {}) {
    return {
      churchId: churchA,
      attestedByUserId: 'user-1',
      title: 'Uploaded',
      sourceType: 'AUDIO',
      audio: { buffer: fakeMp3(), filename: 'Sunday Service.MP3', mimeType: 'audio/mpeg' },
      attestation: attestation(),
      ipAddress: null,
      userAgent: null,
      ...overrides,
    }
  }

  it('in azure-functions mode, stores under the church and queues no in-app work', async () => {
    const stored = new Map<string, { body: Buffer; type: string }>()
    const blob = {
      putObject: async (k: string, body: Buffer, type: string) => {
        // The row already names this key when the upload (and so the
        // Function's trigger) happens.
        const row = await prisma.knowledgeDocument.findFirst({ where: { storageKey: k } })
        expect(row).not.toBeNull()
        stored.set(k, { body, type })
      },
      getObject: async () => Buffer.alloc(0),
      deleteObject: async () => undefined,
    }
    const { sermonId } = await ingest.createSermon({ ...upload(), blob })
    const key = `churches/${churchA}/sermons/${sermonId}/Sunday_Service.mp3`
    expect([...stored.keys()]).toEqual([key])
    expect(stored.get(key)!.type).toBe('audio/mpeg')
    expect(await prisma.sermonJob.count({ where: { sermonId } })).toBe(0)
    expect(await statusOf(sermonId)).toBe('PENDING')
  })

  it('refuses bytes that are not the declared audio, before writing anything', async () => {
    const before = await prisma.knowledgeDocument.count()
    const puts: string[] = []
    const blob = {
      putObject: async (k: string) => {
        puts.push(k)
      },
      getObject: async () => Buffer.alloc(0),
      deleteObject: async () => undefined,
    }
    for (const audio of [
      { buffer: Buffer.from('<html><script>alert(1)</script></html>'), filename: 'x.mp3', mimeType: 'audio/mpeg' },
      { buffer: Buffer.concat([Buffer.from('OggS'), Buffer.alloc(16)]), filename: 'x.mp3', mimeType: 'audio/mpeg' },
      { buffer: fakeMp3(), filename: 'x.mp3', mimeType: 'text/html' },
    ]) {
      await expect(ingest.createSermon({ ...upload({ audio }), blob })).rejects.toMatchObject({
        name: 'AudioRejectedError',
        status: 415,
      })
    }
    expect(puts).toEqual([])
    expect(await prisma.knowledgeDocument.count()).toBe(before)
  })

  it('marks the sermon FAILED when the upload fails, rather than pending forever', async () => {
    const blob = {
      putObject: async () => {
        throw new Error('storage down')
      },
      getObject: async () => Buffer.alloc(0),
      deleteObject: async () => undefined,
    }
    const before = await prisma.knowledgeDocument.findMany({ select: { id: true } })
    await expect(ingest.createSermon({ ...upload(), blob })).rejects.toThrow('storage down')
    const created = await prisma.knowledgeDocument.findFirst({
      where: { id: { notIn: before.map((s: { id: string }) => s.id) } },
    })
    expect(created.status).toBe('FAILED')
    expect(await prisma.sermonJob.count({ where: { sermonId: created.id } })).toBe(0)
  })

  it('in in-app mode, still queues transcription', async () => {
    process.env.SERMON_AUDIO_PIPELINE = 'in-app'
    const blob = { putObject: async () => undefined, getObject: async () => Buffer.alloc(0), deleteObject: async () => undefined }
    const { sermonId } = await ingest.createSermon({ ...upload(), blob })
    expect(await prisma.sermonJob.count({ where: { sermonId, kind: 'TRANSCRIBE' } })).toBe(1)
    await prisma.sermonJob.deleteMany({ where: { sermonId } })
  })

  it('refuses an unknown pipeline setting before writing anything', async () => {
    process.env.SERMON_AUDIO_PIPELINE = 'both'
    const before = await prisma.knowledgeDocument.count()
    const blob = { putObject: async () => undefined, getObject: async () => Buffer.alloc(0), deleteObject: async () => undefined }
    await expect(ingest.createSermon({ ...upload(), blob })).rejects.toThrow(/SERMON_AUDIO_PIPELINE/)
    expect(await prisma.knowledgeDocument.count()).toBe(before)
  })
})

describe('sermon-jobs cron without storage', () => {
  const STORAGE_VARS = ['AZURE_STORAGE_ACCOUNT_NAME', 'AZURE_STORAGE_ACCOUNT_KEY', 'AZURE_STORAGE_CONTAINER_NAME', 'CRON_SECRET']
  const saved: Record<string, string | undefined> = {}
  beforeEach(() => {
    for (const v of STORAGE_VARS) saved[v] = process.env[v]
    delete process.env.AZURE_STORAGE_ACCOUNT_NAME
    delete process.env.AZURE_STORAGE_ACCOUNT_KEY
    delete process.env.AZURE_STORAGE_CONTAINER_NAME
    process.env.CRON_SECRET = 'cron-secret-for-tests'
  })
  afterEach(() => {
    for (const v of STORAGE_VARS) {
      if (saved[v] === undefined) delete process.env[v]
      else process.env[v] = saved[v]
    }
  })

  function cronRequest() {
    return new Request('http://localhost/api/cron/sermon-jobs', {
      method: 'POST',
      headers: { authorization: 'Bearer cron-secret-for-tests' },
    })
  }

  it('answers 200 when no transcription is waiting, and never claims a transcription job', async () => {
    await prisma.sermonJob.deleteMany({})
    const ok = await cron.POST(cronRequest())
    expect(ok.status).toBe(200)

    const id = await azureSermon(churchA)
    await prisma.sermonJob.create({ data: { sermonId: id, kind: 'TRANSCRIBE' } })
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    let res
    try {
      res = await cron.POST(cronRequest())
    } finally {
      spy.mockRestore()
    }
    expect(res.status).toBe(503)
    const body = await res.json()
    expect(body.transcriptionWaiting).toBe(1)
    const job = await prisma.sermonJob.findFirst({ where: { sermonId: id } })
    expect(job.status).toBe('QUEUED')
    expect(job.attempts).toBe(0)
    await prisma.sermonJob.deleteMany({ where: { sermonId: id } })
  })
})

describe('legacy storage keys', () => {
  it('the layout migration rewrites own-church keys and leaves foreign ones alone', async () => {
    const own = randomUUID()
    const foreign = randomUUID()
    await prisma.knowledgeDocument.create({
      data: {
        id: own,
        churchId: churchA,
        ownerId: await ownerForChurch(churchA),
        title: 'Legacy',
        sourceType: 'AUDIO',
        storageKey: `sermons/${churchA}/${own}/old.mp3`,
      },
    })
    await prisma.knowledgeDocument.create({
      data: {
        id: foreign,
        churchId: churchA,
        ownerId: await ownerForChurch(churchA),
        title: 'Legacy foreign',
        sourceType: 'AUDIO',
        storageKey: `sermons/${churchB}/${foreign}/old.mp3`,
      },
    })
    // The migration file names the table as it was called when it was
    // written. 20261122140000 renamed sermons to knowledge_documents, so
    // replaying this statement standalone needs the current name -- the
    // migration itself is untouched, because a migration describes the
    // schema at ITS point in history and rewriting one would make the
    // history a lie.
    //
    // What is under test is the key-rewriting logic and its idempotence, not
    // the table's name, so substituting here keeps the assertion honest.
    const sql = fs
      .readFileSync(
        path.join(
          process.cwd(),
          'prisma',
          'migrations',
          '20260916230100_sermon_storage_key_layout',
          'migration.sql'
        ),
        'utf8'
      )
      .replace(/"sermons"/g, '"knowledge_documents"')
    await prisma.$executeRawUnsafe(sql)
    // Running it twice is harmless.
    await prisma.$executeRawUnsafe(sql)

    const a = await prisma.knowledgeDocument.findUnique({ where: { id: own } })
    const b = await prisma.knowledgeDocument.findUnique({ where: { id: foreign } })
    expect(a.storageKey).toBe(`churches/${churchA}/sermons/${own}/old.mp3`)
    expect(b.storageKey).toBe(`sermons/${churchB}/${foreign}/old.mp3`)
  })
})

export {}

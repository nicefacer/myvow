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

let churchId: string
let terms: string

/**
 * Every sermon this church owns, the ones a job chained included.
 *
 * Refuses to answer before beforeAll has set churchId, because Prisma reads
 * `where: { churchId: undefined }` as no filter at all: every scoped query
 * built on this would quietly widen back to the whole table, which is the
 * thing this file is being fixed for.
 */
async function ourSermonIds(): Promise<string[]> {
  if (!churchId) throw new Error('ourSermonIds called before beforeAll set churchId')
  const rows = await prisma.sermon.findMany({ where: { churchId }, select: { id: true } })
  return rows.map((r: { id: string }) => r.id)
}

/**
 * Every job claimNextJob would actually hand out right now, table-wide, in the
 * order it would hand them out: the same predicate as its candidate query in
 * jobs.ts, in one place, NOW() comparison included -- the database's clock,
 * not this process's, for the reason the comment there gives.
 *
 * Claimable is not the same thing as QUEUED, and that difference is what the
 * claim-race test below used to get wrong. failJob requeues a retryable job
 * with `runAfter = now + 2**attempts minutes`, so a backed-off job is QUEUED
 * and counted while claimNextJob skips it for minutes.
 */
async function claimableJobs(): Promise<{ id: string; sermonId: string }[]> {
  return (await prisma.$queryRawUnsafe(
    `SELECT "id", "sermonId" FROM "sermon_jobs"
       WHERE "status" = 'QUEUED' AND "runAfter" <= NOW() AND "attempts" < ${jobs.MAX_ATTEMPTS}
       ORDER BY "runAfter" ASC`
  )) as { id: string; sermonId: string }[]
}

async function claimableCount(): Promise<number> {
  return (await claimableJobs()).length
}

/**
 * Claims and runs this church's jobs until none of them is claimable.
 *
 * Driven by claimNextJob, because claiming is what the cron route does and
 * exercising it is half the point of this suite. But claimNextJob is GLOBAL:
 * it takes the head of sermon_jobs by runAfter, whosever row that is. So a job
 * it hands back is checked before being run -- another owner's row, from the
 * azure suite or from another run of these suites against this same
 * disposable database, is put back the way it was found rather than run
 * against a blob fake that has never seen its object.
 *
 * What this does NOT promise is that the church's queue is empty afterwards,
 * and the three tests that broke here all assumed that it did. A job of ours
 * that another run claimed and failed is parked on failJob's exponential
 * backoff, where `runAfter <= NOW()` skips it: QUEUED, counted, unclaimable
 * for minutes, and nothing here can wait that out or should pretend to.
 * Callers that need a particular sermon finished say so, with drainSermon.
 *
 * Returns the ids of any jobs it had to put back -- the rows standing between
 * this church and the head of the queue.
 */
async function drainClaimable(): Promise<string[]> {
  const putBack = new Set<string>()

  for (let i = 0; i < 50; i += 1) {
    const mine = new Set(await ourSermonIds())
    const claimable = await claimableJobs()
    if (!claimable.some((j) => mine.has(j.sermonId))) return [...putBack]

    const job = await jobs.claimNextJob()
    if (!job) return [...putBack]

    if (!mine.has(job.sermonId)) {
      // Claiming already moved it, so undo the claim exactly: QUEUED again,
      // attempts back down, startedAt cleared. Seeing the same row a second
      // time means it heads the queue and this drain cannot get past it, so
      // stop rather than spin, and let the caller report it.
      await prisma.sermonJob.update({
        where: { id: job.id },
        data: { status: 'QUEUED', attempts: { decrement: 1 }, startedAt: null },
      })
      if (putBack.has(job.id)) return [...putBack]
      putBack.add(job.id)
      continue
    }

    await jobs.runJob(job, { ai: sharedAi.ai, blob: shared.blob })
  }
  throw new Error('drainClaimable did not finish within 50 jobs')
}

/**
 * Runs one sermon's work to completion -- the EMBED that TRANSCRIBE chains
 * included -- and says what is left if it could not.
 *
 * The saying is the point. Before it, one undrained job surfaced two and three
 * tests later as a QUEUED count of 2 where 1 was expected, a sermon still
 * PENDING after a drain, and a TypeError about `attempts` thrown from inside
 * failJob: three symptoms, not one of which named the job behind them, and the
 * diagnosis took three sittings. The lastError below is usually the whole
 * answer.
 */
async function drainSermon(sermonId: string): Promise<void> {
  const blockedBy = await drainClaimable()

  const left = await prisma.sermonJob.findMany({
    where: { sermonId, status: { in: ['QUEUED', 'RUNNING'] } },
    orderBy: { runAfter: 'asc' },
  })
  if (left.length === 0) return

  const described = left
    .map(
      (j: {
        id: string
        kind: string
        status: string
        attempts: number
        runAfter: Date
        lastError: string | null
      }) =>
        `${j.kind} ${j.id} status=${j.status} attempts=${j.attempts} ` +
        `runAfter=${j.runAfter.toISOString()} lastError=${j.lastError ?? 'none'}`
    )
    .join('; ')
  const blocked =
    blockedBy.length > 0
      ? ` Another owner's job held the head of the queue: ${blockedBy.join(', ')}.`
      : ''
  throw new Error(
    `sermon ${sermonId} still has ${left.length} unfinished job(s): ${described}.${blocked}`
  )
}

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
  //
  // This wipe stays global deliberately, and it is now the only thing here
  // that is. The claim-race test needs the whole table to hold exactly one
  // CLAIMABLE row -- claimNextJob takes the global head, so with two claimable
  // rows two workers correctly take one each and the race proves nothing --
  // and no church-scoped delete can establish that. Everything else about the
  // queue is scoped to this church now, and afterAll clears this church's own
  // jobs, so the wipe guards against earlier runs rather than being how this
  // suite gets along with its siblings.
  await prisma.sermonJob.deleteMany({})
  await prisma.sermonChunk.deleteMany({})
  await prisma.sermonAttestation.deleteMany({})
  await prisma.sermon.deleteMany({})

  const church = await prisma.church.create({
    data: { name: 'Pipeline Chapel', slug: `pipeline-${Date.now()}` },
    select: { id: true },
  })
  churchId = church.id
  terms = buildSermonAttestationTerms({ churchName: 'Pipeline Chapel' })
}, 60000)

afterAll(async () => {
  // The last test deliberately leaves a job QUEUED on a backoff -- that is
  // what it proves. Left behind, it is exactly the row that breaks whoever
  // claims next: QUEUED, counted, and unclaimable for two minutes. Cleared
  // here, scoped to this church, so this suite does not do to another run
  // what was done to it.
  // Guarded rather than scoped-and-hope: if beforeAll failed there is no
  // church to scope to, and this must not fall back to deleting everything.
  if (churchId) {
    await prisma.sermonJob.deleteMany({ where: { sermonId: { in: await ourSermonIds() } } })
  }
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
    const before = await prisma.sermon.count({ where: { churchId } })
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
    expect(await prisma.sermon.count({ where: { churchId } })).toBe(before)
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

    const row = await prisma.sermonAttestation.findUnique({ where: { sermonId } })
    expect(row).not.toBeNull()
    expect(row.attestedByUserId).toBe('user-1')
    expect(row.termsHash).toBe(hashTerms(terms))
    expect(row.termsVersion).toBeGreaterThanOrEqual(1)
    expect(row.ipAddress).toBe('127.0.0.1')
  })
})

describe('job claiming', () => {
  // The same failure mode as the escrow double payout: a read-then-check lets
  // both workers through, and the sermon is transcribed twice at double the
  // API cost with a duplicated chunk set.
  it('REGRESSION: two workers claim the same job exactly once', async () => {
    // Drain first so exactly one job is CLAIMABLE. With two claimable jobs
    // two workers correctly claim one each, which is right behaviour and
    // would make this test pass for the wrong reason.
    //
    // Two assertions where there was one, because the one conflated two
    // different things. That the contended sermon has a single job is about
    // this suite's own fixture, and is scoped to it. That the table holds a
    // single claimable row is what makes the two claims below contend for the
    // same row at all, since claimNextJob orders the whole of sermon_jobs by
    // runAfter and takes the head: any other owner's claimable row would be
    // taken ahead of ours and the two workers would get one each.
    //
    // The assertion that stood in for both counted every QUEUED row in the
    // table, rows claimNextJob would never hand out included -- a job on
    // failJob's backoff is QUEUED and unclaimable -- so a single leftover from
    // another run read as 2 and failed a test about compare-and-swap for a
    // reason that had nothing to do with compare-and-swap.
    await drainClaimable()
    const { sermonId } = await createText('Contended sermon')
    expect(await prisma.sermonJob.count({ where: { sermonId } })).toBe(1)
    expect(await claimableCount()).toBe(1)

    const [a, b] = await Promise.all([jobs.claimNextJob(), jobs.claimNextJob()])
    const claimed = [a, b].filter(Boolean)
    expect(claimed).toHaveLength(1)

    // And the winner is our contended job, claimed once rather than twice: a
    // second successful claim would show here as attempts 2.
    expect(claimed[0].sermonId).toBe(sermonId)
    const contended = await prisma.sermonJob.findFirst({ where: { sermonId } })
    expect(contended.status).toBe('RUNNING')
    expect(contended.attempts).toBe(1)

    // Leave nothing RUNNING behind: a claimed-but-never-run job would block
    // later drains, which is a test-harness leak rather than a product one.
    // Scoped, so it cannot reset a row another suite, or another run against
    // this database, is in the middle of.
    await prisma.sermonJob.updateMany({
      where: { sermonId: { in: await ourSermonIds() }, status: 'RUNNING' },
      data: { status: 'QUEUED', runAfter: new Date(0) },
    })
  })
})

describe('the text pipeline', () => {
  it('reaches READY with every chunk embedded', async () => {
    const { sermonId } = await createText('Text sermon')
    await drainSermon(sermonId)

    const sermon = await prisma.sermon.findUnique({ where: { id: sermonId } })
    expect(sermon.status).toBe('READY')

    const chunks = await prisma.sermonChunk.findMany({
      where: { sermonId },
      orderBy: { ordinal: 'asc' },
    })
    expect(chunks.length).toBeGreaterThan(0)
    // The denormalised tenancy column must be populated, or retrieval filters
    // on it would silently match nothing.
    expect(chunks.every((c: { churchId: string }) => c.churchId === churchId)).toBe(true)
    const ordinals = chunks.map((c: { ordinal: number }) => c.ordinal)
    expect(ordinals).toEqual(ordinals.map((_: number, i: number) => i))

    const withVectors = (await prisma.$queryRawUnsafe(
      `SELECT count(*)::int AS n FROM sermon_chunks WHERE "sermonId" = '${sermonId}' AND embedding IS NOT NULL`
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
    const row = await prisma.sermon.findUnique({ where: { id: sermonId } })
    expect(row.storageKey).toBe(`churches/${churchId}/sermons/${sermonId}/sunday.mp3`)
    expect(shared.stored.has(row.storageKey)).toBe(true)
    expect(row.mimeType).toBe('audio/mpeg')

    const transcribedBefore = sharedAi.calls.transcribed
    await drainSermon(sermonId)

    const sermon = await prisma.sermon.findUnique({ where: { id: sermonId } })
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

    await drainSermon(sermonId)

    expect(await prisma.sermonChunk.count({ where: { sermonId } })).toBeGreaterThan(0)
    const before = await prisma.sermon.findUnique({ where: { id: sermonId } })
    expect(before.encryptedTranscript).not.toBeNull()

    await takedown.takedownSermon({
      sermonId,
      reason: 'Rights holder notice',
      requester: 'agent@example.com',
      blob: shared.blob,
    })

    // Everything derived is gone.
    expect(await prisma.sermonChunk.count({ where: { sermonId } })).toBe(0)
    expect(shared.deleted).toContain(before.storageKey)
    expect(shared.stored.has(before.storageKey)).toBe(false)

    // The tombstone remains.
    const after = await prisma.sermon.findUnique({ where: { id: sermonId } })
    expect(after.status).toBe('TAKEN_DOWN')
    expect(after.encryptedTranscript).toBeNull()
    expect(after.keyVersion).toBeNull()
    expect(after.takedownAt).not.toBeNull()
    expect(after.takedownReason).toBe('Rights holder notice')
    expect(after.takedownRequester).toBe('agent@example.com')

    // And the attestation survives -- it is the evidence of who authorised it.
    expect(await prisma.sermonAttestation.findUnique({ where: { sermonId } })).not.toBeNull()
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
    // Clear what this church has claimable first, so the job claimed below is
    // the one created here.
    await drainClaimable()
    const { sermonId } = await createText('Failing sermon')

    const failing = {
      async embed() {
        throw new Error('provider unavailable')
      },
      async transcribe() {
        throw new Error('provider unavailable')
      },
    }

    // claimNextJob is nullable and says so: null for an empty queue, and null
    // for a lost claim race. Neither is about this test, which is why the
    // comment above used to call the job claimed here unambiguously ours and
    // leave it there. Asserted now rather than assumed -- the version that
    // assumed it handed the null straight to runJob, which dereferenced it
    // inside failJob and reported this test as a TypeError about `attempts` in
    // library code, pointing at nothing. tsc could not have caught that: this
    // file `require`s the module after repointing DATABASE_URL, so `jobs` is
    // `any` here however runJob is declared.
    const job = await jobs.claimNextJob()
    expect(job).not.toBeNull()
    expect(job.sermonId).toBe(sermonId)

    await expect(jobs.runJob(job, { ai: failing, blob: shared.blob })).rejects.toThrow(
      /provider unavailable/
    )

    const after = await prisma.sermonJob.findUnique({ where: { id: job.id } })
    expect(after.lastError).toContain('provider unavailable')
    // Requeued for a later attempt rather than abandoned.
    expect(after.status).toBe('QUEUED')
    expect(after.runAfter.getTime()).toBeGreaterThan(Date.now())

    const sermon = await prisma.sermon.findUnique({ where: { id: sermonId } })
    expect(sermon.status).not.toBe('READY')
  }, 60000)

  it('REGRESSION: runJob refuses a job that is not there rather than failing it', async () => {
    // The other half of the same bug. claimNextJob returns null routinely and
    // runJob's contract is non-null, but nothing enforced that: the null
    // travelled into the try, threw on `job.kind`, and was handed to failJob,
    // which died on `job.attempts`. What a caller saw was a TypeError in
    // library code naming neither the caller nor the queue.
    //
    // Worth a test rather than trust, because the callers that most need it
    // get no help from tsc: these suites `require` the module after repointing
    // DATABASE_URL, so runJob is `any` to them whatever it is declared as.
    await expect(jobs.runJob(null, { ai: sharedAi.ai, blob: shared.blob })).rejects.toThrow(
      /claimNextJob returns null/
    )
  })
})

// Marks this file a module rather than a global script, so its top-level
// names do not collide with the other integration suites under tsc.
export {}

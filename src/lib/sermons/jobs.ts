/**
 * The sermon work queue.
 *
 * Work is rows rather than promises for two reasons: a 45-minute sermon cannot
 * transcribe inside an HTTP request, and a retry has to survive a process
 * restart. Neither is true of an in-memory queue.
 */
import { prisma } from '@/lib/prisma'
import { Prisma, type SermonJob, type SermonJobKind } from '@prisma/client'
import { chunkTranscript } from '@/lib/sermons/chunking'
import { assertEmbeddingShape, type SermonAiAdapter } from '@/lib/sermons/ai'
import { keyBelongsTo, type BlobPort } from '@/lib/storage/blob'
import { encryptToBytes, decryptFromBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import { checkSermonScripture, type VerseLookup } from '@/lib/sermons/scripture-check'

export const MAX_ATTEMPTS = 3

export interface JobDeps {
  ai: SermonAiAdapter
  blob: BlobPort
  /** Seam for tests. Defaults to the seeded corpus. */
  lookupVerses?: VerseLookup
}

/**
 * Claims one job, atomically.
 *
 * The same compare-and-swap as releaseEscrow, for the same reason. Two workers
 * that both read a QUEUED row would both run it: the sermon would be
 * transcribed twice at double the API cost, and the embed job would write a
 * duplicate chunk set that retrieval would then return twice. updateMany with
 * a status guard lets exactly one win.
 */
export async function claimNextJob(
  opts: { kinds?: SermonJobKind[] } = {}
): Promise<SermonJob | null> {
  const kinds = opts.kinds ?? (['TRANSCRIBE', 'EMBED'] as SermonJobKind[])
  if (kinds.length === 0) return null
  // runAfter is compared against the DATABASE clock, not the application's.
  //
  // runAfter defaults to now() in the database. Comparing it to a JS Date
  // compares two different clocks, and a database even milliseconds ahead of
  // the app server makes a freshly created job briefly unclaimable -- it sits
  // queued until the skew elapses, for no reason a reader could see. Measured
  // at 30ms against a local container; across hosts it can be far worse.
  const candidates = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "sermon_jobs"
    WHERE "status" = 'QUEUED'::"SermonJobStatus"
      AND "runAfter" <= NOW()
      AND "attempts" < ${MAX_ATTEMPTS}
      AND "kind"::text IN (${Prisma.join(kinds)})
    ORDER BY "runAfter" ASC
    LIMIT 1
  `
  const candidate = candidates[0]
  if (!candidate) return null

  const claimed = await prisma.sermonJob.updateMany({
    where: { id: candidate.id, status: 'QUEUED' },
    data: { status: 'RUNNING', startedAt: new Date(), attempts: { increment: 1 } },
  })
  // Another worker got there first. Not an error -- just nothing to do.
  if (claimed.count === 0) return null

  return prisma.sermonJob.findUnique({ where: { id: candidate.id } })
}

async function completeJob(jobId: string): Promise<void> {
  await prisma.sermonJob.update({ where: { id: jobId }, data: { status: 'DONE' } })
}

/**
 * Records a failure and decides whether to retry.
 *
 * While attempts remain the job returns to QUEUED with exponential backoff. On
 * the last attempt both the job and the sermon are marked FAILED, so a sermon
 * that cannot be processed is visibly stuck rather than sitting in a
 * processing state forever.
 */
async function failJob(job: SermonJob, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error)
  const truncated = message.slice(0, 1000)
  const exhausted = job.attempts >= MAX_ATTEMPTS

  await prisma.sermonJob.update({
    where: { id: job.id },
    data: exhausted
      ? { status: 'FAILED', lastError: truncated }
      : {
          status: 'QUEUED',
          lastError: truncated,
          runAfter: new Date(Date.now() + 2 ** job.attempts * 60_000),
        },
  })

  if (exhausted) {
    await prisma.sermon.update({
      where: { id: job.sermonId },
      data: { status: 'FAILED', lastError: truncated },
    })
  }
}

async function runTranscribe(job: SermonJob, deps: JobDeps): Promise<void> {
  const sermon = await prisma.sermon.findUnique({
    where: { id: job.sermonId },
    select: { id: true, churchId: true, storageKey: true, status: true },
  })
  if (!sermon) throw new Error(`Unknown sermon ${job.sermonId}`)
  if (sermon.status === 'TAKEN_DOWN') return
  if (!sermon.storageKey) throw new Error('Audio sermon has no storage key.')
  // One credential reads every church's audio; this check is what keeps a
  // corrupted key from transcribing another church's sermon into this one.
  if (!keyBelongsTo(sermon.storageKey, { churchId: sermon.churchId, sermonId: sermon.id })) {
    throw new Error('Storage key does not belong to this sermon.')
  }

  await prisma.sermon.update({ where: { id: sermon.id }, data: { status: 'TRANSCRIBING' } })

  const audio = await deps.blob.getObject(sermon.storageKey)
  const { text, durationSeconds } = await deps.ai.transcribe(audio, sermon.storageKey)

  if (!text.trim()) throw new Error('Transcription returned no text.')

  await prisma.sermon.update({
    where: { id: sermon.id },
    data: {
      encryptedTranscript: encryptToBytes(text),
      keyVersion: PHI_KEY_VERSION,
      durationSeconds,
      status: 'CHUNKING',
    },
  })

  // Chained rather than done inline: embedding is separately retryable, and a
  // transcription that succeeded should never be repeated because embedding
  // failed.
  await prisma.sermonJob.create({ data: { sermonId: sermon.id, kind: 'EMBED' } })
}

async function runEmbed(job: SermonJob, deps: JobDeps): Promise<void> {
  const sermon = await prisma.sermon.findUnique({
    where: { id: job.sermonId },
    select: { id: true, churchId: true, encryptedTranscript: true, status: true },
  })
  if (!sermon) throw new Error(`Unknown sermon ${job.sermonId}`)
  if (sermon.status === 'TAKEN_DOWN') return
  if (!sermon.encryptedTranscript) throw new Error('Sermon has no transcript to embed.')

  await prisma.sermon.update({ where: { id: sermon.id }, data: { status: 'EMBEDDING' } })

  const transcript = decryptFromBytes(Buffer.from(sermon.encryptedTranscript))
  const chunks = chunkTranscript(transcript)
  if (chunks.length === 0) throw new Error('Transcript produced no chunks.')

  const vectors = await deps.ai.embed(chunks.map((c) => c.content))
  if (vectors.length !== chunks.length) {
    throw new Error(`Got ${vectors.length} embeddings for ${chunks.length} chunks.`)
  }

  // A retry must not leave the previous attempt's chunks behind, or retrieval
  // would return each passage more than once.
  await prisma.sermonChunk.deleteMany({ where: { sermonId: sermon.id } })

  for (let i = 0; i < chunks.length; i += 1) {
    assertEmbeddingShape(vectors[i])
    const created = await prisma.sermonChunk.create({
      data: {
        sermonId: sermon.id,
        churchId: sermon.churchId,
        ordinal: chunks[i].ordinal,
        content: chunks[i].content,
        // The span and the continuation flags are what let a passage matched
        // mid-argument be rejoined to its neighbours at answer time
        // (sermons/stitching.ts). Written with the passage, because they
        // describe this exact text and nothing else can recover them later.
        charStart: chunks[i].charStart,
        charEnd: chunks[i].charEnd,
        continuesPrev: chunks[i].continuesPrev,
        continuesNext: chunks[i].continuesNext,
      },
      select: { id: true },
    })
    // Prisma cannot write a vector column, so this one field goes in raw. The
    // value is a joined list of numbers that have each passed a finite check,
    // so it cannot carry SQL.
    // $1::uuid, not $1: the parameter binds as text and Postgres has no
    // uuid = text operator, so the cast is required rather than cosmetic.
    await prisma.$executeRawUnsafe(
      `UPDATE sermon_chunks SET embedding = '[${vectors[i].join(',')}]'::vector WHERE id = $1::uuid`,
      created.id
    )
  }

  // Scripture checked on the whole transcript before the sermon is
  // searchable, so the church's report is complete from the first answer.
  // Not a gate: answer-time screening judges every passage regardless, and a
  // corpus outage here must not keep a church's teaching offline. A failure
  // leaves the passages unchecked for the sermon-jobs sweep to retry.
  try {
    await checkSermonScripture(sermon.id, { lookup: deps.lookupVerses, transcript })
  } catch (err) {
    console.error('[sermons] scripture check deferred to sweep', sermon.id, err)
  }

  // READY last. Until this line the sermon is invisible to search, so a
  // partially embedded sermon can never answer a member's question with three
  // chunks of twelve.
  await prisma.sermon.update({ where: { id: sermon.id }, data: { status: 'READY' } })
}

export async function runJob(job: SermonJob, deps: JobDeps): Promise<void> {
  // The declared type says non-null and every caller in src/ checks, because
  // claimNextJob returns null routinely -- an empty queue, and a lost claim
  // race. A caller that forwarded that null anyway got no complaint from
  // here: `job.kind` below threw inside the try, and the catch then handed
  // the same null to failJob, which dereferenced `job.attempts`. What came
  // out was a TypeError in library code, several frames from the missing
  // check, blaming whatever the job was meant to do. Refused at the door
  // instead, where the message names the actual mistake.
  //
  // Not defensive typing for its own sake. The integration suites `require`
  // this module after repointing DATABASE_URL -- PrismaClient reads that
  // variable once, at construction -- which types the import as `any`, so
  // tsc cannot hold them to this signature and a runtime check is the only
  // check they get.
  if (!job) {
    throw new TypeError(
      'runJob was given no job. claimNextJob returns null; check it before calling.'
    )
  }

  try {
    if (job.kind === 'TRANSCRIBE') await runTranscribe(job, deps)
    else await runEmbed(job, deps)
    await completeJob(job.id)
  } catch (err) {
    await failJob(job, err)
    throw err
  }
}

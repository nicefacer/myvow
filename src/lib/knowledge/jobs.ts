/**
 * The knowledge corpus work queue.
 *
 * The same shape as src/lib/sermons/jobs.ts, and for the same two reasons: a
 * 45-minute recording cannot be transcribed inside an HTTP request, and a
 * retry has to survive a process restart. Neither is true of an in-memory
 * queue.
 *
 * It is a separate queue rather than a kind on sermon_jobs because the two
 * corpora have opposite promises attached to them and a single runner reaching
 * both would be one bug away from writing a church's private sermon into a
 * denomination-wide index. Separate tables make that a compile error rather
 * than a code review.
 *
 * What is reused outright: the chunker, the embedding adapter and the
 * scripture checker. Those are about text, not about tenancy, and a second
 * implementation of any of them would be a second thing to get wrong.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { Prisma, type ResourceJob, type ResourceJobKind } from '@prisma/client'
import { chunkTranscript } from '@/lib/sermons/chunking'
import { assertEmbeddingShape, type SermonAiAdapter } from '@/lib/sermons/ai'
import { knowledgeKeyBelongsTo, type BlobPort } from '@/lib/storage/blob'
import { decryptFromBytes, encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import { advanceResource } from '@/lib/knowledge/timeline'
import { checkResourceScripture } from '@/lib/knowledge/scripture'
import type { VerseLookup } from '@/lib/sermons/scripture-check'

export const MAX_ATTEMPTS = 3

export interface KnowledgeJobDeps {
  ai: SermonAiAdapter
  blob: BlobPort
  /** Seam for tests. Defaults to the seeded corpus. */
  lookupVerses?: VerseLookup
}

/**
 * Claims one job, atomically.
 *
 * The same compare-and-swap as the sermon queue. Two workers that both read a
 * QUEUED row would both run it: the recording would be transcribed twice at
 * double the cost, and the embed job would write a duplicate passage set that
 * retrieval would then return twice. updateMany with a status guard lets
 * exactly one win.
 *
 * runAfter is compared against the DATABASE clock, not the application's:
 * runAfter defaults to now() in the database, and comparing it to a JS Date
 * compares two clocks, which makes a freshly created job briefly unclaimable
 * for no reason a reader could see.
 */
export async function claimNextKnowledgeJob(
  opts: { kinds?: ResourceJobKind[] } = {}
): Promise<ResourceJob | null> {
  const kinds = opts.kinds ?? (['TRANSCRIBE', 'EMBED'] as ResourceJobKind[])
  if (kinds.length === 0) return null

  const candidates = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "resource_jobs"
    WHERE "status" = 'QUEUED'::"ResourceJobStatus"
      AND "runAfter" <= NOW()
      AND "attempts" < ${MAX_ATTEMPTS}
      AND "kind"::text IN (${Prisma.join(kinds)})
    ORDER BY "runAfter" ASC
    LIMIT 1
  `
  const candidate = candidates[0]
  if (!candidate) return null

  const claimed = await prisma.resourceJob.updateMany({
    where: { id: candidate.id, status: 'QUEUED' },
    data: { status: 'RUNNING', startedAt: new Date(), attempts: { increment: 1 } },
  })
  if (claimed.count === 0) return null

  return prisma.resourceJob.findUnique({ where: { id: candidate.id } })
}

async function completeJob(jobId: string): Promise<void> {
  await prisma.resourceJob.update({ where: { id: jobId }, data: { status: 'DONE' } })
}

/**
 * Records a failure and decides whether to retry.
 *
 * While attempts remain the job returns to QUEUED with exponential backoff. On
 * the last attempt both the job and the resource are marked FAILED, so a
 * resource that cannot be processed is visibly stuck rather than sitting in a
 * processing state forever -- and the contributor's timeline says so in words
 * they can read, with the honest message that they do not need to upload it
 * again.
 */
async function failJob(job: ResourceJob, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error)
  const truncated = message.slice(0, 1000)
  const exhausted = job.attempts >= MAX_ATTEMPTS

  await prisma.resourceJob.update({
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
    await advanceResource({
      resourceId: job.resourceId,
      to: 'FAILED',
      actor: 'SYSTEM',
      note: 'Processing failed after three attempts. We can retry it; you do not need to upload it again.',
      data: { lastError: truncated },
    })
  }
}

async function runTranscribe(job: ResourceJob, deps: KnowledgeJobDeps): Promise<void> {
  const resource = await prisma.knowledgeResource.findUnique({
    where: { id: job.resourceId },
    select: {
      id: true,
      denominationId: true,
      contributorId: true,
      storageKey: true,
      status: true,
    },
  })
  if (!resource) throw new Error(`Unknown resource ${job.resourceId}`)
  // A withdrawal that landed mid-job. Returning rather than throwing: nothing
  // is wrong, and a transcript written now would land on a tombstone.
  if (resource.status === 'WITHDRAWN' || resource.status === 'REJECTED') return
  if (!resource.storageKey) throw new Error('Audio resource has no storage key.')
  // One credential reads every tenant's objects; this check is what keeps a
  // corrupted key from transcribing another contributor's file into this row.
  if (
    !knowledgeKeyBelongsTo(resource.storageKey, {
      denominationId: resource.denominationId,
      contributorId: resource.contributorId,
      resourceId: resource.id,
    })
  ) {
    throw new Error('Storage key does not belong to this resource.')
  }

  const moved = await advanceResource({
    resourceId: resource.id,
    to: 'TRANSCRIBING',
    actor: 'SYSTEM',
  })
  if (!moved.ok) return

  const audio = await deps.blob.getObject(resource.storageKey)
  const { text, durationSeconds } = await deps.ai.transcribe(audio, resource.storageKey)
  if (!text.trim()) throw new Error('Transcription returned no text.')

  await advanceResource({
    resourceId: resource.id,
    to: 'CHUNKING',
    actor: 'SYSTEM',
    data: {
      encryptedBody: encryptToBytes(text),
      keyVersion: PHI_KEY_VERSION,
      durationSeconds,
    },
  })

  // Chained rather than done inline: embedding is separately retryable, and a
  // transcription that succeeded should never be repeated because embedding
  // failed. Transcription is also the step that costs money.
  await prisma.resourceJob.create({ data: { resourceId: resource.id, kind: 'EMBED' } })
}

async function runEmbed(job: ResourceJob, deps: KnowledgeJobDeps): Promise<void> {
  const resource = await prisma.knowledgeResource.findUnique({
    where: { id: job.resourceId },
    select: {
      id: true,
      denominationId: true,
      contributorId: true,
      encryptedBody: true,
      status: true,
    },
  })
  if (!resource) throw new Error(`Unknown resource ${job.resourceId}`)
  if (resource.status === 'WITHDRAWN' || resource.status === 'REJECTED') return
  if (!resource.encryptedBody) throw new Error('Resource has no text to embed.')

  const moved = await advanceResource({
    resourceId: resource.id,
    to: 'EMBEDDING',
    actor: 'SYSTEM',
  })
  // Lost the move: either it was withdrawn under us or another worker claimed
  // it. Either way this job has nothing left to do.
  if (!moved.ok) return

  const text = decryptFromBytes(Buffer.from(resource.encryptedBody))
  const chunks = chunkTranscript(text)
  if (chunks.length === 0) throw new Error('The text produced no passages.')

  const vectors = await deps.ai.embed(chunks.map((c) => c.content))
  if (vectors.length !== chunks.length) {
    throw new Error(`Got ${vectors.length} embeddings for ${chunks.length} passages.`)
  }

  // A retry must not leave the previous attempt's passages behind, or
  // retrieval would return each one more than once.
  await prisma.resourceChunk.deleteMany({ where: { resourceId: resource.id } })

  for (let i = 0; i < chunks.length; i += 1) {
    assertEmbeddingShape(vectors[i])
    const created = await prisma.resourceChunk.create({
      data: {
        resourceId: resource.id,
        // Written from the resource row that was just read, never from
        // anything the caller passed. The migration's trigger refuses a
        // mismatch anyway; this is why there is never one to refuse.
        denominationId: resource.denominationId,
        contributorId: resource.contributorId,
        ordinal: chunks[i].ordinal,
        content: chunks[i].content,
      },
      select: { id: true },
    })
    // Prisma cannot write a vector column, so this one field goes in raw. The
    // value is a joined list of numbers that have each passed a finite check,
    // so it cannot carry SQL. $1::uuid, not $1: the parameter binds as text
    // and Postgres has no uuid = text operator.
    await prisma.$executeRawUnsafe(
      `UPDATE resource_chunks SET embedding = '[${vectors[i].join(',')}]'::vector WHERE id = $1::uuid`,
      created.id
    )
  }

  // Scripture checked over the whole text before the resource is searchable,
  // so the contributor's report is complete from the first answer. Not a gate:
  // answer-time screening judges every passage regardless, and a corpus outage
  // must not keep contributed teaching offline. A failure leaves the passages
  // unchecked for the sweep to retry.
  try {
    await checkResourceScripture(resource.id, { lookup: deps.lookupVerses, text })
  } catch (err) {
    console.error('[knowledge] scripture check deferred to sweep', resource.id, err)
  }

  // READY last. Until this line the resource is invisible to search, so a
  // partially embedded resource can never answer with three passages of
  // twelve and credit the contributor for an answer they did not give.
  await advanceResource({ resourceId: resource.id, to: 'READY', actor: 'SYSTEM' })
}

export async function runKnowledgeJob(job: ResourceJob, deps: KnowledgeJobDeps): Promise<void> {
  try {
    if (job.kind === 'TRANSCRIBE') await runTranscribe(job, deps)
    else if (job.kind === 'EMBED') await runEmbed(job, deps)
    else {
      // EXTRACT exists in the enum so the catalogue can describe documents.
      // Nothing queues one today; see docs/knowledge-acquisition.md.
      throw new Error('Document extraction is not implemented.')
    }
    await completeJob(job.id)
  } catch (err) {
    await failJob(job, err)
    throw err
  }
}

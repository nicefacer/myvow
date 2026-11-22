/**
 * Progress reports from the Azure Functions sermon pipeline.
 *
 * The Function transcribes and embeds a sermon outside this app and writes its
 * passages straight into document_chunks. This file is the only way it can move
 * a sermon's status, and READY -- the status that makes passages searchable --
 * is granted only after this app has checked what the Function wrote:
 *
 *   1. every passage carries this sermon's church and an embedding;
 *   2. the transcript is stored, encrypted, as the in-app pipeline stores it;
 *   3. the scripture scan (scripture-check.ts) has run over the whole
 *      transcript and recorded the current revision on every passage.
 *
 * Step 3 is a gate here, though the in-app pipeline treats it as best effort.
 * In-app, the same process wrote the passages a moment earlier; here they were
 * written by another system, and this is the first point this app sees them.
 * If the corpus cannot be read, the sermon stays EMBEDDING with its transcript
 * stored, and the sermon-jobs cron finishes it (finalizePendingAzureSermons)
 * -- a delay, never a READY sermon nobody checked, and never a second paid
 * transcription.
 *
 * Isolation: the report names a church and a sermon; a sermon that is not that
 * church's is answered exactly as a sermon that does not exist. Passages
 * carrying another church's id block READY and are removed.
 */
import { prisma } from '@/lib/prisma'
import type { SermonStatus } from '@prisma/client'
import { z } from 'zod'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import {
  checkSermonScripture,
  SCRIPTURE_CHECK_REVISION,
  type VerseLookup,
} from '@/lib/sermons/scripture-check'
import { audioPipeline } from '@/lib/sermons/pipeline-mode'
import { keyBelongsTo } from '@/lib/storage/blob'

export const WEBHOOK_SOURCE = 'azure-functions:sermon-ingestion'

/** Same ceiling as a pasted transcript (sermons route). */
export const MAX_TRANSCRIPT_CHARS = 500_000
/** Longer than any sermon Whisper accepts at 25 MB. */
const MAX_DURATION_SECONDS = 24 * 60 * 60

const ids = {
  churchId: z.string().uuid(),
  sermonId: z.string().uuid(),
}

export const azureSermonUpdateSchema = z.discriminatedUnion('status', [
  z.object({ ...ids, status: z.literal('TRANSCRIBING') }).strict(),
  z.object({ ...ids, status: z.literal('CHUNKING') }).strict(),
  z.object({ ...ids, status: z.literal('EMBEDDING') }).strict(),
  z
    .object({
      ...ids,
      status: z.literal('READY'),
      transcript: z.string().min(1).max(MAX_TRANSCRIPT_CHARS),
      durationSeconds: z.number().int().min(0).max(MAX_DURATION_SECONDS).nullable(),
    })
    .strict(),
  z
    .object({
      ...ids,
      status: z.literal('FAILED'),
      error: z.string().max(1000),
    })
    .strict(),
])

export type AzureSermonUpdate = z.infer<typeof azureSermonUpdateSchema>

export type UpdateOutcome = {
  http: 200 | 202 | 404 | 409
  body: { status?: SermonStatus; applied: boolean; reason?: string }
}

const PROGRESS_RANK: Partial<Record<SermonStatus, number>> = {
  PENDING: 0,
  TRANSCRIBING: 1,
  CHUNKING: 2,
  EMBEDDING: 3,
}

export interface AzurePipelineDeps {
  lookupVerses?: VerseLookup
}

export async function applyAzureSermonUpdate(
  update: AzureSermonUpdate,
  deps: AzurePipelineDeps = {}
): Promise<UpdateOutcome> {
  if (audioPipeline() !== 'azure-functions') {
    // The in-app pipeline owns audio. Accepting reports now is how both
    // pipelines end up processing, and overwriting, the same sermon.
    return { http: 409, body: { applied: false, reason: 'The Azure pipeline is not enabled.' } }
  }

  const sermon = await prisma.knowledgeDocument.findUnique({
    where: { id: update.sermonId },
    select: { id: true, churchId: true, status: true, sourceType: true, storageKey: true },
  })
  // Not this church's sermon is answered as no sermon at all, so a caller
  // cannot learn which ids exist elsewhere.
  if (!sermon || sermon.churchId !== update.churchId) {
    return { http: 404, body: { applied: false, reason: 'Sermon not found.' } }
  }

  if (sermon.status === 'TAKEN_DOWN') {
    // The Function may have written passages after the takedown purged them.
    // The takedown's promise wins.
    await prisma.documentChunk.deleteMany({ where: { documentId: sermon.id } })
    return { http: 200, body: { status: 'TAKEN_DOWN', applied: false, reason: 'Sermon was taken down.' } }
  }

  if (
    sermon.sourceType !== 'AUDIO' ||
    !sermon.storageKey ||
    !keyBelongsTo(sermon.storageKey, { churchId: sermon.churchId, sermonId: sermon.id })
  ) {
    return { http: 409, body: { applied: false, reason: 'Sermon has no audio for this pipeline.' } }
  }

  // Queued before the switch to the Azure pipeline: the in-app jobs own it.
  const inAppJobs = await prisma.sermonJob.count({
    where: { sermonId: sermon.id, kind: 'TRANSCRIBE' },
  })
  if (inAppJobs > 0) {
    return { http: 409, body: { applied: false, reason: 'Sermon is owned by the in-app pipeline.' } }
  }

  if (sermon.status === 'READY') {
    // Terminal. A redelivered or late report changes nothing.
    return { http: 200, body: { status: 'READY', applied: false } }
  }

  if (update.status === 'FAILED') {
    const res = await prisma.knowledgeDocument.updateMany({
      where: { id: sermon.id, status: { notIn: ['READY', 'TAKEN_DOWN'] } },
      data: { status: 'FAILED', lastError: update.error.slice(0, 1000) },
    })
    return { http: 200, body: { status: 'FAILED', applied: res.count > 0 } }
  }

  if (update.status === 'READY') {
    return requestReady(sermon, update, deps)
  }

  // Progress. Only forward, except that a FAILED sermon may start again: that
  // is Event Grid redelivering after the Function gave up.
  const target = PROGRESS_RANK[update.status] as number
  const current = PROGRESS_RANK[sermon.status]
  if (sermon.status === update.status) {
    return { http: 200, body: { status: sermon.status, applied: false } }
  }
  const restart = sermon.status === 'FAILED' && update.status === 'TRANSCRIBING'
  if (!restart && (current === undefined || target < current)) {
    return {
      http: 409,
      body: { status: sermon.status, applied: false, reason: 'Status cannot move backwards.' },
    }
  }
  // A restart clears the failed attempt's transcript and passages. Left in
  // place, they would look to finalizePendingAzureSermons like a finished run
  // and could be promoted while the new attempt is still writing.
  const res = await prisma.$transaction(async (tx) => {
    const moved = await tx.knowledgeDocument.updateMany({
      where: { id: sermon.id, status: sermon.status },
      data: {
        status: update.status,
        ...(restart ? { lastError: null, encryptedTranscript: null, keyVersion: null } : {}),
      },
    })
    if (restart && moved.count > 0) {
      await tx.documentChunk.deleteMany({ where: { documentId: sermon.id } })
    }
    return moved
  })
  if (res.count === 0) {
    return { http: 409, body: { applied: false, reason: 'Sermon changed concurrently; retry.' } }
  }
  return { http: 200, body: { status: update.status, applied: true } }
}

async function requestReady(
  sermon: { id: string; churchId: string; status: SermonStatus },
  update: Extract<AzureSermonUpdate, { status: 'READY' }>,
  deps: AzurePipelineDeps
): Promise<UpdateOutcome> {
  if (sermon.status !== 'EMBEDDING') {
    return {
      http: 409,
      body: { status: sermon.status, applied: false, reason: 'Sermon is not at EMBEDDING.' },
    }
  }

  // Stored first: it is what the church's report and the cron's retry need,
  // and storing it is harmless if READY is then refused.
  await prisma.knowledgeDocument.updateMany({
    where: { id: sermon.id, status: 'EMBEDDING' },
    data: {
      encryptedTranscript: encryptToBytes(update.transcript),
      keyVersion: PHI_KEY_VERSION,
      durationSeconds: update.durationSeconds,
    },
  })

  return finalizeAzureSermon(sermon.id, deps)
}

/**
 * Promotes an Azure-processed sermon to READY if, and only if, its passages
 * are sound and every one has been scripture-checked at the current revision.
 */
export async function finalizeAzureSermon(
  sermonId: string,
  deps: AzurePipelineDeps = {}
): Promise<UpdateOutcome> {
  const sermon = await prisma.knowledgeDocument.findUnique({
    where: { id: sermonId },
    select: { id: true, churchId: true, status: true, encryptedTranscript: true },
  })
  if (!sermon) return { http: 404, body: { applied: false, reason: 'Sermon not found.' } }
  if (sermon.status !== 'EMBEDDING' || !sermon.encryptedTranscript) {
    return { http: 409, body: { status: sermon.status, applied: false, reason: 'Not awaiting READY.' } }
  }

  const chunks = await prisma.documentChunk.findMany({
    where: { documentId: sermonId },
    select: { id: true, churchId: true },
  })
  if (chunks.length === 0) {
    return fail(sermonId, 'The pipeline reported READY but stored no passages.')
  }
  if (chunks.some((c) => c.churchId !== sermon.churchId)) {
    // Another church's id on this sermon's passages. Removed, never searchable.
    await prisma.documentChunk.deleteMany({ where: { documentId: sermonId } })
    return fail(sermonId, 'Passages were written under the wrong church and were removed.')
  }
  const missing = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(*)::bigint AS n FROM "document_chunks"
    WHERE "documentId" = ${sermonId}::uuid AND "embedding" IS NULL
  `
  if (Number(missing[0]?.n ?? 0) > 0) {
    return fail(sermonId, 'Some passages were stored without an embedding.')
  }

  try {
    // Reads the transcript it just stored, so the scan sees the whole sermon.
    await checkSermonScripture(sermonId, { lookup: deps.lookupVerses })
  } catch (err) {
    console.error('[sermons] azure sermon scripture check deferred', sermonId, err)
    return pending('Scripture check could not run; the sermon-jobs cron will retry.')
  }

  const unchecked = await prisma.documentChunk.count({
    where: {
      documentId: sermonId,
      OR: [
        { scriptureCheckRevision: null },
        { scriptureCheckRevision: { lt: SCRIPTURE_CHECK_REVISION } },
      ],
    },
  })
  if (unchecked > 0) {
    return pending('Scripture check has not covered every passage yet.')
  }

  // Conditional: a takedown between the checks and here must win.
  const promoted = await prisma.knowledgeDocument.updateMany({
    where: { id: sermonId, status: 'EMBEDDING' },
    data: { status: 'READY', lastError: null },
  })
  if (promoted.count === 0) {
    const now = await prisma.knowledgeDocument.findUnique({ where: { id: sermonId }, select: { status: true } })
    if (now?.status === 'TAKEN_DOWN') {
      await prisma.documentChunk.deleteMany({ where: { documentId: sermonId } })
    }
    return { http: 409, body: { status: now?.status, applied: false, reason: 'Sermon changed concurrently.' } }
  }
  return { http: 200, body: { status: 'READY', applied: true } }
}

function pending(reason: string): UpdateOutcome {
  // 202: accepted, nothing for the Function to retry -- the cron finishes it.
  return { http: 202, body: { status: 'EMBEDDING', applied: false, reason } }
}

async function fail(sermonId: string, reason: string): Promise<UpdateOutcome> {
  await prisma.knowledgeDocument.updateMany({
    where: { id: sermonId, status: { notIn: ['READY', 'TAKEN_DOWN'] } },
    data: { status: 'FAILED', lastError: reason },
  })
  return { http: 409, body: { status: 'FAILED', applied: false, reason } }
}

/**
 * The cron's half of the gate: Azure sermons whose READY was refused only
 * because the scan could not run. Recognised by what requestReady leaves
 * behind -- EMBEDDING, a stored transcript, and no in-app job.
 */
export async function finalizePendingAzureSermons(
  opts: { max?: number; lookupVerses?: VerseLookup; now?: Date } = {}
): Promise<{ promoted: number; waiting: number; stalled: number }> {
  const stalled = await failStalledAzureSermons(opts.now ?? new Date())
  const candidates = await prisma.knowledgeDocument.findMany({
    where: {
      status: 'EMBEDDING',
      sourceType: 'AUDIO',
      encryptedTranscript: { not: null },
      jobs: { none: {} },
    },
    select: { id: true },
    orderBy: { updatedAt: 'asc' },
    take: opts.max ?? 25,
  })
  let promoted = 0
  let waiting = 0
  for (const { id } of candidates) {
    try {
      const out = await finalizeAzureSermon(id, { lookupVerses: opts.lookupVerses })
      if (out.body.applied) promoted += 1
      else if (out.http === 202) waiting += 1
    } catch (err) {
      console.error('[sermons] azure sermon finalize failed', id, err)
      waiting += 1
    }
  }
  return { promoted, waiting, stalled }
}

/** Longer than any run: a 10-minute Function timeout plus Event Grid retries. */
export const AZURE_STALL_AFTER_MS = 2 * 60 * 60 * 1000

/**
 * Fails Azure-pipeline sermons that stopped moving.
 *
 * Without this, a Function that crashed before it could report, or an Event
 * Grid subscription that was never created, leaves a sermon "processing"
 * forever -- the quiet failure the cron's counts exist to expose. FAILED is
 * visible to the church and lets a redelivery start again. A sermon waiting
 * only for the scripture check (EMBEDDING with a transcript) is not stalled;
 * finalize handles it.
 */
async function failStalledAzureSermons(now: Date): Promise<number> {
  if (audioPipeline() !== 'azure-functions') return 0
  const before = new Date(now.getTime() - AZURE_STALL_AFTER_MS)
  const base = { sourceType: 'AUDIO' as const, jobs: { none: {} }, updatedAt: { lt: before } }
  const neverStarted = await prisma.knowledgeDocument.updateMany({
    where: { ...base, status: 'PENDING', storageKey: { not: null } },
    data: {
      status: 'FAILED',
      lastError: 'The Azure pipeline never picked this sermon up. Check the Event Grid subscription, then upload again.',
    },
  })
  const stopped = await prisma.knowledgeDocument.updateMany({
    where: {
      ...base,
      OR: [
        { status: { in: ['TRANSCRIBING', 'CHUNKING'] } },
        { status: 'EMBEDDING', encryptedTranscript: null },
      ],
    },
    data: { status: 'FAILED', lastError: 'The Azure pipeline stopped reporting progress.' },
  })
  return neverStarted.count + stopped.count
}

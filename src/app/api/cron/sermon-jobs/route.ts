import { NextResponse } from 'next/server'
import { claimNextJob, runJob } from '@/lib/sermons/jobs'
import { sermonAiAdapter } from '@/lib/sermons/ai'
import { blobStore, blobConfigured } from '@/lib/storage/blob'
import { checkPendingSermonScripture } from '@/lib/sermons/scripture-check'
import { finalizePendingAzureSermons } from '@/lib/sermons/azure-pipeline'
import { prisma } from '@/lib/prisma'
import type { SermonJobKind } from '@prisma/client'

/**
 * Processes queued sermon work: transcription, then embedding.
 *
 * Triggered by an authenticated request rather than a platform-specific
 * scheduler, so the same route serves a Contabo cron entry, an Azure
 * scheduled task, or a long-lived loop. Jobs are claimed atomically, so
 * running two of these concurrently is safe -- they will not process the same
 * sermon twice.
 *
 * Fails safe: if this never runs, sermons stay in their processing state and
 * nothing is lost. But a sermon stuck forever is this subsystem's quiet
 * failure, so the response reports counts for monitoring.
 *
 * Each run also checks the scripture in any sermon passage not yet checked by
 * the current checker -- passages indexed before the check existed, written by
 * another pipeline, or judged by an older revision -- so a church's report of
 * unverifiable scripture catches up without anyone asking.
 *
 * It also finishes sermons the Azure Functions pipeline processed whose READY
 * was held back because the scripture check could not run at the time.
 *
 * Without blob storage configured, embedding still runs (a pasted transcript
 * needs no storage); only transcription waits, and the route answers 503 only
 * when transcription work is actually waiting, so a text-only deployment is
 * not reported as failing every two minutes.
 */

/** Bounded so one invocation cannot run indefinitely. */
const MAX_JOBS_PER_RUN = 10

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Needs only the database, so it runs even when storage is not configured.
  const scripture: { checked: number; failed: number } | { error: string } =
    await checkPendingSermonScripture().catch((err) => {
      console.error('[cron] sermon scripture sweep failed', err)
      return { error: 'Scripture sweep failed; see server logs.' }
    })

  // After the sweep, so a sermon whose passages it just checked can be
  // promoted in the same run.
  const azure: { promoted: number; waiting: number; stalled: number } | { error: string } =
    await finalizePendingAzureSermons().catch((err) => {
      console.error('[cron] azure sermon finalize failed', err)
      return { error: 'Azure sermon finalize failed; see server logs.' }
    })

  const storage = blobConfigured()
  // Transcription reads audio from storage. Without it, claiming a
  // transcription job would only burn its attempts.
  const kinds: SermonJobKind[] = storage ? ['TRANSCRIBE', 'EMBED'] : ['EMBED']

  let processed = 0
  let failed = 0

  for (let i = 0; i < MAX_JOBS_PER_RUN; i += 1) {
    const job = await claimNextJob({ kinds })
    if (!job) break

    try {
      await runJob(job, { ai: sermonAiAdapter, blob: blobStore })
      processed += 1
    } catch (err) {
      // runJob has already recorded the error and scheduled a retry. Caught
      // here so one bad sermon does not abandon the rest of the batch.
      console.error('[cron] sermon job failed', job.id, err instanceof Error ? err.message : err)
      failed += 1
    }
  }

  if (!storage) {
    const waiting = await prisma.sermonJob.count({
      where: { kind: 'TRANSCRIBE', status: 'QUEUED' },
    })
    if (waiting > 0) {
      return NextResponse.json(
        {
          error: 'Blob storage is not configured; audio sermons cannot be transcribed.',
          transcriptionWaiting: waiting,
          processed,
          failed,
          scripture,
          azure,
        },
        { status: 503 }
      )
    }
  }

  return NextResponse.json({ processed, failed, scripture, azure })
}

import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { claimNextKnowledgeJob, runKnowledgeJob } from '@/lib/knowledge/jobs'
import { checkPendingResourceScripture } from '@/lib/knowledge/scripture'
import { sermonAiAdapter } from '@/lib/sermons/ai'
import { azureBlob, blobConfigured } from '@/lib/storage/blob'
import { isCronAuthorized } from '@/lib/course-builder/http'
import type { ResourceJobKind } from '@prisma/client'

/**
 * Processes queued knowledge-corpus work: transcription, then embedding.
 *
 * A separate route from /api/cron/sermon-jobs, and a separate queue behind it,
 * for the reason the two corpora are separate tables: one runner reaching both
 * would be one bug away from writing a church's private sermon into a
 * denomination-wide index. Scheduling them together is fine; sharing a runner
 * is not.
 *
 * Triggered by an authenticated request rather than a platform-specific
 * scheduler, so the same route serves a cron entry, an Azure scheduled task,
 * or a loop. Jobs are claimed atomically, so running two of these concurrently
 * is safe.
 *
 * Fails safe: if this never runs, resources stay in their processing state and
 * nothing is lost. But a resource stuck forever is this subsystem's quiet
 * failure -- and the contributor is watching a timeline that has stopped
 * moving -- so the response reports counts for monitoring.
 *
 * Each run also scripture-checks any passage not yet judged by the current
 * checker, so a contributor's report of unverifiable scripture catches up
 * without anyone asking.
 *
 * Without blob storage configured, embedding still runs (pasted text needs no
 * storage); only transcription waits, and the route answers 503 only when
 * transcription work is actually waiting, so a text-only deployment is not
 * reported as failing every two minutes.
 */

/** Bounded so one invocation cannot run indefinitely. */
const MAX_JOBS_PER_RUN = 10

export async function POST(req: Request) {
  // Constant-time, via the shared helper: a plain comparison on a bearer
  // secret leaks its prefix through response timing.
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Needs only the database, so it runs even when storage is not configured.
  const scripture: { checked: number; failed: number } | { error: string } =
    await checkPendingResourceScripture().catch((err) => {
      console.error('[cron] knowledge scripture sweep failed', err)
      return { error: 'Scripture sweep failed; see server logs.' }
    })

  const storage = blobConfigured()
  // Transcription and extraction both read their file from storage. Without
  // it, claiming either would only burn its attempts. Embedding reads the
  // stored text and needs none.
  const kinds: ResourceJobKind[] = storage
    ? ['TRANSCRIBE', 'EXTRACT', 'EMBED']
    : ['EMBED']

  let processed = 0
  let failed = 0

  for (let i = 0; i < MAX_JOBS_PER_RUN; i += 1) {
    const job = await claimNextKnowledgeJob({ kinds })
    if (!job) break
    try {
      await runKnowledgeJob(job, { ai: sermonAiAdapter, blob: azureBlob })
      processed += 1
    } catch (err) {
      // runKnowledgeJob has already recorded the error and scheduled a retry.
      // Caught here so one bad resource does not abandon the rest of the batch.
      console.error(
        '[cron] knowledge job failed',
        job.id,
        err instanceof Error ? err.message : err
      )
      failed += 1
    }
  }

  if (!storage) {
    const waiting = await prisma.resourceJob.count({
      where: { kind: { in: ['TRANSCRIBE', 'EXTRACT'] }, status: 'QUEUED' },
    })
    if (waiting > 0) {
      return NextResponse.json(
        {
          error:
            'Blob storage is not configured; recordings cannot be transcribed and documents cannot be read.',
          storageWorkWaiting: waiting,
          processed,
          failed,
          scripture,
        },
        { status: 503 }
      )
    }
  }

  return NextResponse.json({ processed, failed, scripture })
}

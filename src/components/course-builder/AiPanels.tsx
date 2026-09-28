'use client'

/**
 * AI status in the builder: the progress of a background course build, and
 * the Reviewer's findings. Polls only while a job is queued or running.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertOctagon, AlertTriangle, CheckCircle2, Info, Loader2, ShieldCheck, Sparkles, XCircle } from 'lucide-react'
import type { AiJob, BuilderClient } from './builder-api'
import type { ReviewIssue } from '@/lib/course-builder/ai-schemas'
import type { Selection } from './types'
import { toast } from '@/components/ui/use-toast'

const POLL_MS = 3000
const active = (j: AiJob | null | undefined) => j?.status === 'QUEUED' || j?.status === 'RUNNING'

export function useCourseAiJobs(client: BuilderClient, onBuildFinished: () => void) {
  const [jobs, setJobs] = useState<{ build: AiJob | null; review: AiJob | null }>({ build: null, review: null })
  const prevBuild = useRef<AiJob | null>(null)
  const finished = useRef(onBuildFinished)
  finished.current = onBuildFinished

  const refresh = useCallback(async () => {
    try {
      const next = await client.aiJobs()
      if (active(prevBuild.current) && next.build && !active(next.build)) finished.current()
      prevBuild.current = next.build
      setJobs(next)
    } catch {
      // Status is advisory; the next poll or a reload recovers.
    }
  }, [client])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    if (!active(jobs.build) && !active(jobs.review)) return
    const t = setInterval(() => void refresh(), POLL_MS)
    return () => clearInterval(t)
  }, [jobs.build, jobs.review, refresh])

  return { jobs, refresh }
}

export function BuildBanner({ job, client, onChanged }: { job: AiJob | null; client: BuilderClient; onChanged: () => void }) {
  const [cancelling, setCancelling] = useState(false)
  if (!job) return null
  const failures: { type: string; error: string }[] = job.result?.failed ?? []
  if (active(job)) {
    const pct = job.total ? Math.round((job.progress * 100) / job.total) : 0
    return (
      <div className="rounded-xl border border-mv-rose/30 bg-mv-rose/5 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-sm font-semibold text-mv-plum">
            <Loader2 className="w-4 h-4 animate-spin" /> The AI is writing your course: {job.progress} of {job.total} drafts done
          </p>
          <button
            type="button"
            disabled={cancelling}
            onClick={async () => {
              setCancelling(true)
              try {
                await client.cancelJob(job.id)
                onChanged()
              } catch (err) {
                toast({ title: 'Could not cancel', description: (err as Error).message, variant: 'destructive' })
              } finally {
                setCancelling(false)
              }
            }}
            className="text-sm font-medium text-slate-600 underline hover:text-red-600"
          >
            Cancel build
          </button>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-white" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Build progress">
          <div className="h-full bg-mv-rose transition-all" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-2 text-xs text-slate-500">You can leave this page; the build carries on. The course unlocks for editing when it finishes.</p>
      </div>
    )
  }
  if (job.status === 'FAILED') {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        <XCircle className="w-4 h-4 mt-0.5 shrink-0" /> The AI build did not finish. Lessons that were written are kept; you can generate the rest from each lesson.
      </div>
    )
  }
  if (job.status === 'SUCCEEDED' && failures.length > 0) {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
        <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> The course was built, but {failures.length} draft{failures.length === 1 ? '' : 's'} could not be written. Open those lessons and use the AI buttons to try again.
      </div>
    )
  }
  return null
}

const SEVERITY_ICON = { HIGH: AlertOctagon, MEDIUM: AlertTriangle, LOW: Info } as const
const SEVERITY_STYLE = { HIGH: 'text-red-700 bg-red-50 border-red-200', MEDIUM: 'text-amber-800 bg-amber-50 border-amber-200', LOW: 'text-slate-700 bg-slate-50 border-slate-200' } as const
const CATEGORY_LABEL: Record<string, string> = {
  GRAMMAR: 'Grammar',
  TONE: 'Tone',
  MEDICAL_SAFETY: 'Safety',
  ACCURACY: 'Accuracy',
  CONSISTENCY: 'Consistency',
  SCRIPTURE: 'Scripture',
  READING_LEVEL: 'Reading level',
}

export function ReviewPanel({
  job,
  client,
  readOnly,
  onStarted,
  onSelect,
}: {
  job: AiJob | null
  client: BuilderClient
  readOnly: boolean
  onStarted: () => void
  onSelect: (s: Selection) => void
}) {
  const [starting, setStarting] = useState(false)
  const issues: ReviewIssue[] = job?.status === 'SUCCEEDED' ? (job.result?.issues ?? []) : []
  const order = { HIGH: 0, MEDIUM: 1, LOW: 2 }
  const sorted = [...issues].sort((a, b) => order[a.severity] - order[b.severity])
  const high = issues.filter((i) => i.severity === 'HIGH').length

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-bold text-slate-900">
          <ShieldCheck className="w-5 h-5 text-mv-plum" /> AI review
        </h3>
        {!readOnly && (
          <button
            type="button"
            disabled={starting || active(job)}
            onClick={async () => {
              setStarting(true)
              try {
                await client.aiReview()
                onStarted()
              } catch (err) {
                toast({ title: 'Could not start the review', description: (err as Error).message, variant: 'destructive' })
              } finally {
                setStarting(false)
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-mv-plum hover:text-mv-plum disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4" /> {job ? 'Review again' : 'Review this course'}
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Checks reading level and every scripture reference against the Bible text, then asks the AI about grammar, tone, safety, accuracy and consistency. It advises; you decide.
      </p>

      {active(job) && job && (
        <p className="mt-3 flex items-center gap-2 text-sm text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin" /> Reviewing {job.progress} of {job.total} activities...
        </p>
      )}
      {job?.status === 'FAILED' && <p className="mt-3 text-sm text-red-700">The review did not finish. Try again.</p>}
      {job?.status === 'SUCCEEDED' && issues.length === 0 && (
        <p className="mt-3 flex items-center gap-2 text-sm text-emerald-700">
          <CheckCircle2 className="w-4 h-4" /> No problems found{job.finishedAt ? ` (${new Date(job.finishedAt).toLocaleString()})` : ''}.
        </p>
      )}
      {sorted.length > 0 && (
        <>
          <p className="mt-3 text-sm text-slate-700">
            {issues.length} finding{issues.length === 1 ? '' : 's'}
            {high > 0 && <span className="font-semibold text-red-700"> -- {high} need attention before you submit</span>}
          </p>
          <ul className="mt-2 space-y-2">
            {sorted.slice(0, 50).map((issue, i) => {
              const Icon = SEVERITY_ICON[issue.severity]
              return (
                <li key={i} className={`rounded-lg border px-3 py-2 text-sm ${SEVERITY_STYLE[issue.severity]}`}>
                  <div className="flex items-start gap-2">
                    <Icon className="w-4 h-4 mt-0.5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p>
                        <span className="font-semibold">{CATEGORY_LABEL[issue.category] ?? issue.category}:</span> {issue.problem}
                      </p>
                      {issue.excerpt && <p className="mt-1 truncate text-xs italic opacity-80">&ldquo;{issue.excerpt}&rdquo;</p>}
                      {issue.suggestion && <p className="mt-1 text-xs">{issue.suggestion}</p>}
                      {issue.activityId && (
                        <button type="button" onClick={() => onSelect({ kind: 'activity', id: issue.activityId as string })} className="mt-1 text-xs font-semibold underline">
                          Open this activity
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}

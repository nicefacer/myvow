'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { format, formatDistanceStrict } from 'date-fns'
import type { ReviewPriority, ReviewStatus } from '@prisma/client'
import { Badge } from '@/components/ui/badge'
import { RevealIdentityButton } from '@/components/reviews/RevealIdentityButton'

/**
 * The queue, as a person works it.
 *
 * Everything on a row is either the case's own standing or something the
 * reviewer decides with. Nothing on it names a member: the rows arrive from
 * listQueue, which has no path to User at all, and the one control that can
 * produce a name is the audited reveal at the end of the row.
 *
 * Dates cross the server boundary as ISO strings and `now` as a number, both
 * chosen deliberately. A client component that read the clock itself would
 * render one answer on the server and a different one a moment later in the
 * browser, and React would reconcile the mismatch by silently keeping one of
 * them -- so "3 minutes overdue" and "due in 3 minutes" would be a coin toss on
 * the rows that matter most. Fixing the clock at the render makes the page
 * deterministic, and re-reading the queue is what advances it.
 *
 * `reasonMinLength` and `feedbackMaxLength` arrive as props for a related
 * reason. @/lib/reviews/reveal and @/lib/reviews/transitions own those bounds
 * and both import PrismaClient, so importing the values here would drag the
 * database client into the browser bundle. The server component imports them
 * and passes them down, which keeps one source of truth without that cost.
 */

/** One row of `listQueue`, with its dates flattened for the client boundary. */
export interface QueueTableRow {
  id: string
  subjectRef: string
  subjectRefKind: 'SUBJECT' | 'ROW'
  priority: ReviewPriority
  status: ReviewStatus
  /** ISO 8601, in UTC, as the server serialised it. */
  dueAt: string
  createdAt: string
  claimedAt: string | null
  riskLevel: string | null
  brief: string
  plan: { pathway: string; completedDays: number; totalDays: number } | null
}

const PRIORITY_STYLE: Record<ReviewPriority, string> = {
  URGENT: 'bg-red-50 text-red-700 border-red-200',
  HIGH: 'bg-amber-50 text-amber-800 border-amber-200',
  NORMAL: 'bg-gray-50 text-gray-600 border-gray-200',
}

/**
 * The grades this column can hold, lowercased the way the column stores them.
 * An unrecognised value is styled as unknown rather than as safe: the queue must
 * not make a grade nobody mapped look like a judgement that the case is fine.
 */
const RISK_STYLE: Record<string, string> = {
  urgent: 'bg-red-50 text-red-700 border-red-200',
  high: 'bg-amber-50 text-amber-800 border-amber-200',
  moderate: 'bg-sky-50 text-sky-800 border-sky-200',
  low: 'bg-emerald-50 text-emerald-800 border-emerald-200',
}

/** PENDING and CLAIMED are still owed an answer; the other two are finished. */
function isOpen(status: ReviewStatus): boolean {
  return status === 'PENDING' || status === 'CLAIMED'
}

/**
 * A finished case cannot breach a deadline. Without this, every completed
 * URGENT case in the list would be permanently marked overdue and nobody could
 * ever clear it -- which trains reviewers to read the marking as decoration,
 * and the marking only works if it is rare.
 */
function isOverdue(row: QueueTableRow, now: number): boolean {
  return isOpen(row.status) && Date.parse(row.dueAt) < now
}

/**
 * The list is for choosing which case to open. The brief behind it is a
 * clinical document that can run to paragraphs, and the case file carries the
 * rest of it.
 */
function firstLine(brief: string): string {
  const line = brief.split('\n').find((candidate) => candidate.trim() !== '')
  return line?.trim() ?? ''
}

async function errorFrom(res: Response, fallback: string): Promise<string> {
  const payload = await res.json().catch(() => null)
  return (payload as { error?: string } | null)?.error ?? fallback
}

/**
 * The controls on one row.
 *
 * Claim and complete only. Release is deliberately absent: it is gated on
 * ADMIN/SUPER_ADMIN by /api/admin/reviews/[reviewId]/release, precisely so that
 * a reviewer cannot erase the record of their own abandoned claim, and a button
 * that 403s for most of the people looking at this page is worse than no
 * button. Cancelling is likewise a decision about somebody else's case that
 * wants its own surface with its own stated reason, not a row action a
 * mis-aimed click can reach.
 */
function RowActions({
  row,
  feedbackMaxLength,
  reasonMinLength,
}: {
  row: QueueTableRow
  feedbackMaxLength: number
  reasonMinLength: number
}) {
  const router = useRouter()
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function post(path: string, body?: unknown) {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/admin/reviews/${row.id}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      if (!res.ok) {
        // The route's own words, not a generic failure. A 409 here means the
        // case moved -- somebody else claimed it, or it was withdrawn -- and
        // which of those happened is what decides what the reviewer does next.
        throw new Error(await errorFrom(res, 'That did not go through. Reload the queue.'))
      }
      // The row is redrawn from the server rather than patched here. A locally
      // patched row would show this reviewer a claim that the next reader of
      // the queue cannot see, and the queue's whole job is to be one shared
      // account of who is working what.
      router.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not go through.')
    } finally {
      setBusy(false)
    }
  }

  const answer = feedback.trim()

  return (
    <div className="space-y-2">
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}

      {row.status === 'PENDING' && (
        <button
          type="button"
          onClick={() => post('claim')}
          disabled={busy}
          className="w-full rounded bg-slate-900 px-2 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? 'Working...' : 'Claim this case'}
        </button>
      )}

      {row.status === 'CLAIMED' && (
        <div className="space-y-1">
          <label className="block text-xs text-slate-600">
            Your answer to the member
            <textarea
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              maxLength={feedbackMaxLength}
              rows={3}
              className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-xs"
            />
          </label>
          <button
            type="button"
            onClick={() => post('complete', { reviewerFeedback: answer })}
            // The route refuses an empty answer, and only the holder of the
            // claim may complete at all. Disabling here spares a reviewer a
            // 400 on work they have already done; the route is still what
            // decides.
            disabled={busy || answer.length === 0}
            className="w-full rounded bg-slate-900 px-2 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? 'Working...' : 'Complete this case'}
          </button>
        </div>
      )}

      <RevealIdentityButton reviewId={row.id} reasonMinLength={reasonMinLength} />
    </div>
  )
}

export function QueueTable({
  rows,
  now,
  reasonMinLength,
  feedbackMaxLength,
  emptyMessage = 'No cases are currently awaiting review.',
}: {
  rows: QueueTableRow[]
  now: number
  reasonMinLength: number
  feedbackMaxLength: number
  emptyMessage?: string
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b bg-gray-50 text-xs uppercase text-gray-500">
          <tr>
            <th className="px-4 py-3 font-medium">Priority</th>
            <th className="px-4 py-3 font-medium">Due</th>
            <th className="px-4 py-3 font-medium">Risk</th>
            <th className="px-4 py-3 font-medium">Case</th>
            <th className="px-4 py-3 font-medium">What was asked</th>
            <th className="px-4 py-3 font-medium">Status</th>
            <th className="px-4 py-3 font-medium">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-200">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                {emptyMessage}
              </td>
            </tr>
          ) : (
            rows.map((row) => {
              const overdue = isOverdue(row, now)
              const risk = (row.riskLevel || '').toLowerCase()
              const gap = formatDistanceStrict(Date.parse(row.dueAt), now)
              return (
                <tr
                  key={row.id}
                  data-testid={`queue-row-${row.id}`}
                  /*
                   * A breached row is marked three ways, and only one of them
                   * is colour.
                   *
                   * The word OVERDUE is in the Due cell, the marking is bold,
                   * and the row carries a thick left rule. A reviewer who
                   * cannot distinguish red from grey, a printed copy of this
                   * page, and a screenshot pasted into a handover note all
                   * still carry the signal. Ordering is the fourth: listQueue
                   * returns worst-first by priority and then by deadline, so
                   * the rows that breached first are already at the top.
                   */
                  className={`bg-white transition-colors hover:bg-gray-50 ${
                    overdue ? 'border-l-4 border-l-red-600' : ''
                  }`}
                >
                  <td className="whitespace-nowrap px-4 py-4">
                    <Badge variant="outline" className={PRIORITY_STYLE[row.priority]}>
                      {row.priority}
                    </Badge>
                  </td>
                  <td className="whitespace-nowrap px-4 py-4">
                    {isOpen(row.status) ? (
                      overdue ? (
                        <>
                          <div
                            data-testid={`overdue-marker-${row.id}`}
                            className="font-bold text-red-700"
                          >
                            ! OVERDUE
                          </div>
                          <div className="text-xs text-gray-600">{gap} past due</div>
                        </>
                      ) : (
                        <div className="text-gray-600">Due in {gap}</div>
                      )
                    ) : (
                      <div className="text-gray-400">Closed</div>
                    )}
                    <div className="mt-0.5 text-xs text-gray-400">
                      Asked {format(new Date(row.createdAt), 'MMM d, yyyy')}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-4">
                    <Badge
                      variant="outline"
                      className={RISK_STYLE[risk] || 'bg-gray-50 text-gray-500 border-gray-200'}
                    >
                      {risk ? `${risk.toUpperCase()} RISK` : 'RISK UNASSESSED'}
                    </Badge>
                  </td>
                  <td className="px-4 py-4">
                    {/*
                      The member is named by their pseudonym, never by their
                      name. A ref of kind ROW belongs to this one request rather
                      than to the person, so it is labelled differently: two ROW
                      refs must not be read as two different members.
                    */}
                    <div className="font-mono text-xs text-gray-900" title={row.subjectRef}>
                      {row.subjectRef.slice(0, 8)}
                    </div>
                    <div className="mt-0.5 text-xs text-gray-400">
                      {row.subjectRefKind === 'SUBJECT' ? 'subject ref' : 'request ref only'}
                    </div>
                    {row.plan ? (
                      <div className="mt-0.5 text-xs text-emerald-700">
                        Plan: {row.plan.completedDays}/{row.plan.totalDays} days -{' '}
                        {row.plan.pathway}
                      </div>
                    ) : (
                      <div className="mt-0.5 text-xs text-gray-400">No active plan</div>
                    )}
                  </td>
                  <td className="max-w-md px-4 py-4 text-gray-700">
                    <p className="line-clamp-2">{firstLine(row.brief)}</p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-4">
                    <Badge variant={row.status === 'PENDING' ? 'outline' : 'default'}>
                      {row.status}
                    </Badge>
                    {row.claimedAt ? (
                      <div className="mt-0.5 text-xs text-gray-400">
                        Claimed {format(new Date(row.claimedAt), 'MMM d, HH:mm')}
                      </div>
                    ) : null}
                  </td>
                  <td className="w-56 px-4 py-4 align-top">
                    <RowActions
                      row={row}
                      feedbackMaxLength={feedbackMaxLength}
                      reasonMinLength={reasonMinLength}
                    />
                  </td>
                </tr>
              )
            })
          )}
        </tbody>
      </table>
    </div>
  )
}

'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { format, formatDistanceStrict } from 'date-fns'
import type { ReviewPriority, ReviewStatus } from '@prisma/client'
import { Badge } from '@/components/ui/badge'
import { RevealIdentityButton } from '@/components/reviews/RevealIdentityButton'
import { ReasonedTransitionButton } from '@/components/reviews/ReasonedTransitionButton'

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
 * `reasonMinLength`, `feedbackMaxLength` and the transition-reason bounds
 * arrive as props for a related reason. @/lib/reviews/reveal and @/lib/reviews/transitions own those bounds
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
  /**
   * The staff account holding the claim, or null. A staff id and never a
   * member's -- see the field of the same name on QueueRow for why carrying it
   * does not breach the pseudonymity the rest of this row is built on.
   */
  reviewerId: string | null
  riskLevel: string | null
  brief: string
  /**
   * Whether `brief` is our drafted clinical document or the free text the
   * member's own browser sent. The cell says which, because a clinical
   * synthesis and an unreviewed string a person typed are not the same evidence
   * and were previously rendered identically.
   */
  briefSource: 'BRIEF' | 'MEMBER_NOTE'
  plan: { pathway: string; completedDays: number; totalDays: number } | null
}

/**
 * Which moves the viewer may make, decided on the server from their role.
 *
 * Carried as data rather than inferred here, so the table never renders a
 * control whose route would refuse the person looking at it. A button that
 * answers 401 for most of its audience is a dead button.
 */
export interface QueuePermissions {
  /** Staff cancel, from PENDING or CLAIMED. Every STAFF_ROLES viewer. */
  cancel: boolean
  /** Supervisor release, from CLAIMED only. SUPERVISOR_ROLES only. */
  release: boolean
}

/** A claim holder's name as the server resolved it; null when it could not be read. */
export interface QueueHolderLabel {
  name: string | null
  email: string | null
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
 * Whether this reviewer is the one the queue will let answer the case.
 *
 * Both halves are load-bearing. A null `reviewerId` is nobody's claim, and a
 * `viewerId` that arrived empty must not be allowed to match it: that would put
 * the answer box back on rows the reviewer does not hold, which is the failure
 * this check exists to remove, reached from the other side.
 */
function heldByViewer(row: QueueTableRow, viewerId: string): boolean {
  return row.reviewerId !== null && row.reviewerId === viewerId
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
 *
 * This is the whole of the cell, so the brief's opening line has to carry the
 * case. It does, by construction: formatDeterministicBrief opens with the
 * presenting concern for exactly this reason. It used to open with
 * '=== CLINICAL INTAKE BRIEF ===', and every brief-bearing row in this column
 * then read the same four words.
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
 * Claim and complete for the person doing the work; withdraw and release for
 * the moves that take a case out of somebody's hands. Each is rendered only
 * when `permissions` says the viewer's role may make it and the row's state
 * says the move is legal, so nothing here is a button that can only fail.
 *
 * Release is supervisor-only because it erases the row's record of who held
 * the case; the reviewer holding it must not be able to erase that themselves.
 * Its control shows who holds the case, so the supervisor can see whose work
 * they are undoing. Withdraw and release both collect a reason and confirm
 * before sending -- see ReasonedTransitionButton.
 *
 * The answer box is held to the same standard, which is why `viewerId` is here.
 * completeReview refuses anybody but the holder of the claim, so on a claimed
 * row that is not this reviewer's, the box is not a control -- it is an
 * invitation to write four hundred words of clinical judgement and be told 409.
 * Such a row states who has it instead.
 */
function RowActions({
  row,
  viewerId,
  feedbackMaxLength,
  reasonMinLength,
  permissions,
  transitionReasonMinLength,
  transitionReasonMaxLength,
  holderLabel,
}: {
  row: QueueTableRow
  /** The signed-in staff account, as the server resolved it. */
  viewerId: string
  feedbackMaxLength: number
  reasonMinLength: number
  permissions: QueuePermissions
  transitionReasonMinLength: number
  transitionReasonMaxLength: number
  holderLabel: QueueHolderLabel | undefined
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
  // Measured on the raw value, not the trimmed one, because the raw value is
  // what would be sent and what the route measures.
  const over = feedback.length - feedbackMaxLength
  const mine = heldByViewer(row, viewerId)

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

      {row.status === 'CLAIMED' && mine && (
        <div className="space-y-1">
          <label className="block text-xs text-slate-600">
            Your answer to the member
            {/*
              Deliberately not capped with maxLength. A browser enforcing the
              cap truncates a pasted answer at the limit and says nothing, so a
              reviewer who pastes a long clinical note loses its end -- and the
              end of a clinical note is where the plan and the safety advice
              are. Over-length is shown, counted, and refused at the button
              instead, which loses nothing.
            */}
            <textarea
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              rows={3}
              className={`mt-1 w-full rounded border px-2 py-1 text-xs ${
                over > 0 ? 'border-red-600' : 'border-slate-300'
              }`}
            />
          </label>
          {over > 0 ? (
            <p role="alert" className="text-[11px] font-bold text-red-700">
              {over} characters too long. Nothing has been cut: shorten it to {feedbackMaxLength}{' '}
              and it will send.
            </p>
          ) : (
            <p className="text-[11px] text-slate-500">
              {feedback.length} of {feedbackMaxLength} characters.
            </p>
          )}
          <button
            type="button"
            onClick={() => post('complete', { reviewerFeedback: answer })}
            // The route refuses an empty answer and one past the ceiling, and
            // only the holder of the claim may complete at all. Disabling here
            // spares a reviewer a 400 on work they have already done; the route
            // is still what decides.
            disabled={busy || answer.length === 0 || over > 0}
            className="w-full rounded bg-slate-900 px-2 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? 'Working...' : 'Complete this case'}
          </button>
        </div>
      )}

      {row.status === 'CLAIMED' && !mine && (
        /*
          Said plainly rather than left to a refused request. The holder's staff
          id is printed because every reader of this page is staff and can
          resolve it -- it is the same value the complete endpoint already
          returns as `heldBy` on its 409, to the same audience -- and because
          "another reviewer" with no way to find out which one leaves a
          supervisor nothing to act on. A supervisor gets the release control
          below as well; everyone else gets this.
        */
        <p className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-600">
          Another reviewer holds this case, so it is not yours to answer.
          <span className="mt-0.5 block font-mono text-[11px] text-slate-500">
            {row.reviewerId}
          </span>
        </p>
      )}

      {permissions.release && row.status === 'CLAIMED' && row.reviewerId !== null && (
        <ReasonedTransitionButton
          reviewId={row.id}
          action="release"
          label="Release claim to the queue"
          reasonLabel="Why this claim is being released"
          consequence="The holder loses this case and it goes back to waiting for any reviewer."
          confirmLabel="Yes, release the claim"
          reasonMinLength={transitionReasonMinLength}
          reasonMaxLength={transitionReasonMaxLength}
          holder={{
            id: row.reviewerId,
            name: holderLabel?.name ?? null,
            email: holderLabel?.email ?? null,
            claimedAt: row.claimedAt ? format(new Date(row.claimedAt), 'MMM d, HH:mm') : null,
          }}
        />
      )}

      {permissions.cancel && isOpen(row.status) && (
        <ReasonedTransitionButton
          reviewId={row.id}
          action="cancel"
          label="Withdraw case from the queue"
          reasonLabel="Why this case is being withdrawn (not shown to the member)"
          consequence="The case is closed without an answer and leaves the queue for good."
          confirmLabel="Yes, withdraw the case"
          reasonMinLength={transitionReasonMinLength}
          reasonMaxLength={transitionReasonMaxLength}
        />
      )}

      <RevealIdentityButton reviewId={row.id} reasonMinLength={reasonMinLength} />
    </div>
  )
}

export function QueueTable({
  rows,
  now,
  viewerId,
  reasonMinLength,
  feedbackMaxLength,
  emptyMessage,
  permissions,
  transitionReasonMinLength,
  transitionReasonMaxLength,
  holderLabels = {},
}: {
  rows: QueueTableRow[]
  now: number
  /**
   * The signed-in staff account. It decides which claimed rows this reviewer
   * may answer, so it comes from the server's own session lookup rather than
   * from anything the browser could choose.
   */
  viewerId: string
  reasonMinLength: number
  feedbackMaxLength: number
  /**
   * Required, with no default. The default here used to repeat the string the
   * page already passes, which is two copies of one sentence that have to be
   * changed together -- and the whole reason the page words this off the active
   * filter is that one fixed sentence is wrong under at least one tab.
   */
  emptyMessage: string
  /** Resolved from the viewer's role on the server. Required, with no default. */
  permissions: QueuePermissions
  transitionReasonMinLength: number
  transitionReasonMaxLength: number
  /**
   * Names for the staff holding claimed rows, keyed by staff id. Supplied only
   * to supervisors, for the release control; anyone else sees the id.
   */
  holderLabels?: Record<string, QueueHolderLabel>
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
                   *
                   * `data-overdue` so the marking can be asserted on the row
                   * without asserting a class name, which is how these cues
                   * quietly turn back into styling nobody notices going away.
                   */
                  data-overdue={overdue ? 'true' : undefined}
                  className="bg-white transition-colors hover:bg-gray-50"
                >
                  {/*
                    The rule lives on the first CELL, not on the <tr>. A border
                    set on a table row is not painted at all when the table is
                    border-collapse: separate, and the only reason it paints
                    today is that Tailwind's preflight happens to set collapse
                    globally -- so one dropped or scoped reset would silently
                    take away one of the four cues that a member's case has
                    blown its deadline. A cell border paints either way.
                  */}
                  <td
                    data-testid={`priority-cell-${row.id}`}
                    className={`whitespace-nowrap px-4 py-4 ${
                      overdue ? 'border-l-4 border-l-red-600' : ''
                    }`}
                  >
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
                      <div className="text-gray-500">Closed</div>
                    )}
                    <div className="mt-0.5 text-xs text-gray-500">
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
                    <div className="mt-0.5 text-xs text-gray-500">
                      {row.subjectRefKind === 'SUBJECT' ? 'subject ref' : 'request ref only'}
                    </div>
                    {row.plan ? (
                      <div className="mt-0.5 text-xs text-emerald-700">
                        Plan: {row.plan.completedDays}/{row.plan.totalDays} days -{' '}
                        {row.plan.pathway}
                      </div>
                    ) : (
                      <div className="mt-0.5 text-xs text-gray-500">No active plan</div>
                    )}
                  </td>
                  <td className="max-w-md px-4 py-4 text-gray-700">
                    <p className="line-clamp-2">{firstLine(row.brief)}</p>
                    {/*
                      Said on the row, because the two things this cell can hold
                      are not the same evidence. A drafted brief is our own
                      synthesis of the assessment; a member note is free text a
                      browser sent us and nobody has read. Rendering them
                      identically invites a reviewer to weigh an unreviewed
                      sentence as though a clinician had written it.
                    */}
                    {row.briefSource === 'MEMBER_NOTE' ? (
                      <p className="mt-0.5 text-xs text-gray-500">
                        Member note - no brief was drafted
                      </p>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap px-4 py-4">
                    <Badge variant={row.status === 'PENDING' ? 'outline' : 'default'}>
                      {row.status}
                    </Badge>
                    {row.claimedAt ? (
                      <div className="mt-0.5 text-xs text-gray-500">
                        Claimed {format(new Date(row.claimedAt), 'MMM d, HH:mm')}
                      </div>
                    ) : null}
                    {/*
                      Whose claim it is, said on the row itself. "CLAIMED -
                      Claimed Sep 15, 09:30" is true of a case this reviewer is
                      answering and of one they must not touch, and reading the
                      queue means being able to tell those apart at a glance
                      rather than by pressing a button and reading the refusal.
                    */}
                    {row.status === 'CLAIMED' ? (
                      <div className="mt-0.5 text-xs font-medium text-gray-600">
                        {heldByViewer(row, viewerId) ? 'Yours' : 'Held by another reviewer'}
                      </div>
                    ) : null}
                  </td>
                  <td className="w-56 px-4 py-4 align-top">
                    <RowActions
                      row={row}
                      viewerId={viewerId}
                      feedbackMaxLength={feedbackMaxLength}
                      reasonMinLength={reasonMinLength}
                      permissions={permissions}
                      transitionReasonMinLength={transitionReasonMinLength}
                      transitionReasonMaxLength={transitionReasonMaxLength}
                      holderLabel={row.reviewerId ? holderLabels[row.reviewerId] : undefined}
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

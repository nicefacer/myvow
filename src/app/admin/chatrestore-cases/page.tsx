import Link from 'next/link'
import { ReviewStatus } from '@prisma/client'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { format, formatDistanceToNowStrict } from 'date-fns'
import { listQueue, type QueueRow } from '@/lib/reviews/queue'

export const metadata = {
  title: 'Human Case Reviews | ChatRestore',
}

/**
 * The queue staff work from.
 *
 * This page used to fetch the whole User row through the case profile and
 * print the member's name at the head of every line, beside the case's risk
 * assessment. It now reads the queue through listQueue, which never asks for
 * identity at all, and shows instead the things a reviewer actually decides
 * with: how dangerous the case was graded, how late it is, and what the member
 * asked for in their own words.
 *
 * Naming the member is a separate, audited action on the case file rather than
 * a column here -- see the note under the table.
 */

const PRIORITY_STYLE: Record<QueueRow['priority'], string> = {
  URGENT: 'bg-red-50 text-red-700 border-red-200',
  HIGH: 'bg-amber-50 text-amber-800 border-amber-200',
  NORMAL: 'bg-gray-50 text-gray-600 border-gray-200',
}

/**
 * The grades this column can hold, lowercased the way the column stores them.
 * An unrecognised value is styled as unknown rather than as safe: the queue
 * must not make a grade nobody mapped look like a judgement that the case is
 * fine.
 */
const RISK_STYLE: Record<string, string> = {
  urgent: 'bg-red-50 text-red-700 border-red-200',
  high: 'bg-amber-50 text-amber-800 border-amber-200',
  moderate: 'bg-sky-50 text-sky-800 border-sky-200',
  low: 'bg-emerald-50 text-emerald-800 border-emerald-200',
}

/** PENDING and CLAIMED are still owed an answer; the other two are finished. */
function isOpen(status: QueueRow['status']): boolean {
  return status === 'PENDING' || status === 'CLAIMED'
}

function isOverdue(row: QueueRow, now: Date): boolean {
  return isOpen(row.status) && row.dueAt.getTime() < now.getTime()
}

/**
 * The filter, and why a page that already listed every row needed one.
 *
 * A withdrawn case is not deleted -- it keeps its brief, its priority and the
 * reviewer who had opened it -- but until now the only way to look at one was to
 * find it among every case the queue has ever held, ordered by a priority that
 * stopped meaning anything the moment it was cancelled. A member ringing to ask
 * what happened to the request they withdrew is a question staff have to be able
 * to answer, and "scroll until you see it" is not an answer.
 *
 * `null` is the all-cases view and stays the default: the page's job is still
 * the work in front of the team, and a default that hid anything would be the
 * same class of mistake as the tile that counted only PENDING.
 */
const FILTERS: { label: string; status: ReviewStatus | null }[] = [
  { label: 'All', status: null },
  { label: 'Awaiting', status: 'PENDING' },
  { label: 'Claimed', status: 'CLAIMED' },
  { label: 'Answered', status: 'COMPLETED' },
  { label: 'Withdrawn', status: 'CANCELLED' },
]

/**
 * An unknown `?status=` is read as the all-cases view rather than being an
 * error. A staff member who hand-edits the URL should see too much, never too
 * little: a typo that silently produced an empty table would read as "there are
 * no cases", which on this page is the one wrong answer that looks like good
 * news.
 */
function filterFrom(raw: string | string[] | undefined): ReviewStatus | null {
  if (typeof raw !== 'string') return null
  return raw in ReviewStatus ? (raw as ReviewStatus) : null
}

export default async function HumanCaseReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[] }>
}) {
  const selected = filterFrom((await searchParams).status)
  const all = await listQueue({})
  const now = new Date()

  // The two tiles are counted off every case, not off the filtered view. They
  // are the state of the queue, and a tile that read "0 awaiting" because
  // somebody was looking at the withdrawn cases would be a worse lie than the
  // undercount this page's sibling tile was just fixed for.
  const awaiting = all.filter((r) => r.status === 'PENDING').length
  const overdue = all.filter((r) => isOverdue(r, now)).length

  const reviews = selected ? all.filter((r) => r.status === selected) : all

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-gray-900">Human Case Reviews</h1>
        <p className="text-gray-500 mt-2">
          Cases where a member has asked for a person to look at their situation, worst first.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-gray-500">Awaiting Review</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{awaiting}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-gray-500">Past Due</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold ${overdue > 0 ? 'text-red-700' : ''}`}>
              {overdue}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Case Queue</CardTitle>
          <CardDescription>
            Ordered by how the case was graded when the member asked, then by how soon it is owed.
          </CardDescription>
          <nav aria-label="Filter cases by status" className="flex flex-wrap gap-2 pt-3">
            {FILTERS.map((filter) => {
              const active = filter.status === selected
              return (
                <Link
                  key={filter.label}
                  href={filter.status ? `?status=${filter.status}` : '?'}
                  aria-current={active ? 'page' : undefined}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'border-gray-900 bg-gray-900 text-white'
                      : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  {filter.label}
                  <span className="ml-1.5 text-[11px] opacity-70">
                    {filter.status
                      ? all.filter((r) => r.status === filter.status).length
                      : all.length}
                  </span>
                </Link>
              )
            })}
          </nav>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-gray-500 uppercase bg-gray-50 border-b">
                <tr>
                  <th className="px-6 py-3 font-medium">Priority</th>
                  <th className="px-6 py-3 font-medium">Due</th>
                  <th className="px-6 py-3 font-medium">Risk</th>
                  <th className="px-6 py-3 font-medium">Case</th>
                  <th className="px-6 py-3 font-medium">What was asked</th>
                  <th className="px-6 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {reviews.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-8 text-center text-gray-500">
                      {/*
                        Worded off the filter rather than fixed. "No cases are
                        awaiting review" printed under the Withdrawn tab would
                        state something about the live queue that this view did
                        not look at.
                      */}
                      {selected
                        ? 'No cases in this state.'
                        : 'No cases are currently awaiting review.'}
                    </td>
                  </tr>
                ) : (
                  reviews.map((review) => {
                    const overdueRow = isOverdue(review, now)
                    const risk = (review.riskLevel || '').toLowerCase()
                    return (
                      <tr key={review.id} className="bg-white hover:bg-gray-50 transition-colors">
                        <td className="px-6 py-4 whitespace-nowrap">
                          <Badge variant="outline" className={PRIORITY_STYLE[review.priority]}>
                            {review.priority}
                          </Badge>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          {isOpen(review.status) ? (
                            <div
                              className={
                                overdueRow ? 'font-medium text-red-700' : 'text-gray-600'
                              }
                            >
                              {overdueRow
                                ? `${formatDistanceToNowStrict(review.dueAt)} overdue`
                                : `in ${formatDistanceToNowStrict(review.dueAt)}`}
                            </div>
                          ) : (
                            <div className="text-gray-400">Closed</div>
                          )}
                          <div className="text-xs text-gray-400 mt-0.5">
                            Asked {format(review.createdAt, 'MMM d, yyyy')}
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <Badge
                            variant="outline"
                            className={
                              RISK_STYLE[risk] || 'bg-gray-50 text-gray-500 border-gray-200'
                            }
                          >
                            {risk ? risk.toUpperCase() : 'UNASSESSED'}
                          </Badge>
                        </td>
                        <td className="px-6 py-4">
                          {/*
                            The member is named by their pseudonym, never by
                            their name. A ref of kind ROW belongs to this one
                            request rather than to the person, so it is
                            labelled differently: two ROW refs must not be read
                            as two different members.
                          */}
                          <div
                            className="font-mono text-xs text-gray-900"
                            title={review.subjectRef}
                          >
                            {review.subjectRef.slice(0, 8)}
                          </div>
                          <div className="text-xs text-gray-400 mt-0.5">
                            {review.subjectRefKind === 'SUBJECT'
                              ? 'subject ref'
                              : 'request ref only'}
                          </div>
                          {review.plan ? (
                            <div className="text-xs text-emerald-700 mt-0.5">
                              Plan: {review.plan.completedDays}/{review.plan.totalDays} days -{' '}
                              {review.plan.pathway}
                            </div>
                          ) : (
                            <div className="text-xs text-gray-400 mt-0.5">No active plan</div>
                          )}
                        </td>
                        <td className="px-6 py-4 text-gray-700 max-w-md">
                          <p className="line-clamp-3 whitespace-pre-line">{review.brief}</p>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <Badge variant={review.status === 'PENDING' ? 'outline' : 'default'}>
                            {review.status}
                          </Badge>
                          {review.claimedAt ? (
                            <div className="text-xs text-gray-400 mt-0.5">
                              Claimed {format(review.claimedAt, 'MMM d, HH:mm')}
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          {/*
            The seam for the identity reveal.

            Staff sometimes do have to reach a member -- a safeguarding
            referral, a phone call. That is a deliberate, recorded act against
            one case, not a column on a list of every case, and the control for
            it belongs on the case file beside the reveal's audit trail. Until
            that exists there is nothing here to click: a button that revealed
            nothing, or that revealed identity without recording who looked,
            would be worse than the plain statement below.
          */}
          <p className="text-xs text-gray-500 mt-4">
            This queue is worked under pseudonyms. Names and contact details are not shown here;
            reaching a member is a recorded action on the case itself.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}

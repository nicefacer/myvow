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

export default async function HumanCaseReviewPage() {
  const reviews = await listQueue({})
  const now = new Date()
  const awaiting = reviews.filter((r) => r.status === 'PENDING').length
  const overdue = reviews.filter((r) => isOverdue(r, now)).length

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
                      No cases are currently awaiting review.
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

import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ReviewStatus } from '@prisma/client'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { listQueue, type QueueRow } from '@/lib/reviews/queue'
import { REASON_MIN_LENGTH } from '@/lib/reviews/reveal'
import {
  FEEDBACK_MAX_LENGTH,
  TRANSITION_REASON_MAX_LENGTH,
  TRANSITION_REASON_MIN_LENGTH,
} from '@/lib/reviews/transitions'
import { SLA_MINUTES } from '@/lib/reviews/priority'
import { QueueTable, type QueueTableRow } from '@/components/reviews/QueueTable'
import { requireUser } from '@/lib/session'
import { STAFF_ROLES, SUPERVISOR_ROLES } from '@/lib/reviews/transition-response'
import { describeHolders } from '@/lib/reviews/holders'

/**
 * The review queue, served from the admin tree where its address has always
 * belonged.
 *
 * It was moved out of here once, and the reason is the reason the gate in
 * src/middleware.ts is now a registry rather than a blanket. That file gated
 * the whole /admin tree on ADMIN and SUPER_ADMIN, while every route the queue
 * drives -- listing, claiming, completing, revealing -- gates on STAFF_ROLES,
 * which includes STAFF. So the surface built for a pastor sat behind a door a
 * pastor cannot open: the "Cases awaiting review" tile on the staff dashboard
 * linked a staff member straight to /unauthorized. The first fix moved the
 * page into the staff tree, which admitted the people who work the queue, at
 * the cost of the admin sidebar vanishing for the admins who oversee it.
 *
 * The fix that holds is to correct the gate rather than the address. /admin
 * keeps its ADMIN floor for every page except a named registry, and this page
 * is in it: middleware admits STAFF and VOLUNTEER here and leaves the decision
 * to the page. The queue is therefore back where the admin sidebar, the admin
 * dashboard and its endpoints expect it, and the audience of the page and the
 * audience of its endpoints are again meant to be the same set.
 *
 * The check below is still the role list the page has always carried. It
 * becomes a per-person grant only after an admin has assigned the queue to the
 * reviewers who work it -- the queue owes an urgent case an answer inside
 * sixty minutes, and switching the gate before the assignments exist would
 * take it dark.
 *
 * The staff-tree address now redirects here. Two pages rendering the same
 * queue differently is how a reviewer and a supervisor come to disagree about
 * what is outstanding.
 */

export const metadata: Metadata = {
  title: 'Review Queue | MyVow',
}

/**
 * Never cached. This page is the shared account of who is working which case,
 * and a cached copy would show one reviewer a case as free that another has
 * already claimed -- which is exactly the duplicated clinical work the claim
 * transition exists to prevent.
 */
export const dynamic = 'force-dynamic'

/** PENDING and CLAIMED are still owed an answer; the other two are finished. */
function isOpen(status: QueueRow['status']): boolean {
  return status === 'PENDING' || status === 'CLAIMED'
}

function isOverdue(row: QueueRow, now: number): boolean {
  return isOpen(row.status) && row.dueAt.getTime() < now
}

/**
 * The filter, and why a page that already listed every row needs one.
 *
 * A withdrawn case is not deleted -- it keeps its brief, its priority and the
 * reviewer who had opened it -- but without this the only way to look at one is
 * to find it among every case the queue has ever held, ordered by a priority
 * that stopped meaning anything the moment it was cancelled. A member ringing
 * to ask what happened to the request they withdrew is a question staff have to
 * be able to answer, and "scroll until you see it" is not an answer.
 *
 * `null` is the all-cases view and stays the default: the page's job is still
 * the work in front of the team, and a default that hid anything would be the
 * same class of mistake as a tile that counted only PENDING.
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
  // `hasOwn`, not `in`. `in` walks the prototype chain, so `?status=toString`,
  // `?status=constructor` and `?status=valueOf` all answered true, were cast to
  // ReviewStatus, matched no row, and printed "No cases in this state." -- which
  // is precisely the empty table reading as "there are no cases" that this
  // function exists to prevent, arrived at through the check meant to stop it.
  return Object.hasOwn(ReviewStatus, raw) ? (raw as ReviewStatus) : null
}

/**
 * Dates become ISO strings at this boundary rather than crossing as Date
 * objects. The table is a client component and every value it holds is one the
 * server chose; spelling the conversion out here is what stops a later field
 * being spread across without anybody deciding it should be.
 */
function forClient(row: QueueRow): QueueTableRow {
  return {
    id: row.id,
    subjectRef: row.subjectRef,
    subjectRefKind: row.subjectRefKind,
    priority: row.priority,
    status: row.status,
    dueAt: row.dueAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    claimedAt: row.claimedAt ? row.claimedAt.toISOString() : null,
    reviewerId: row.reviewerId,
    riskLevel: row.riskLevel,
    brief: row.brief,
    briefSource: row.briefSource,
    plan: row.plan,
  }
}

export default async function ChatRestoreCasesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[] }>
}) {
  /*
   * The admin login, not the staff one. Middleware has already turned a
   * signed-out visitor away from this path, and it sends them to the admin
   * login because the path is under /admin; this is the backstop for a request
   * that somehow got past it. A backstop that named a different login would
   * give one address two sign-in screens depending on which check fired first.
   */
  const user = await requireUser('/auth/d/login')

  /*
   * The page decides who may read it, and does not leave that to the router.
   *
   * `requireUser` asserts a session and an existing user row and stops there --
   * it knows nothing about roles. Until this check the entire gate on the
   * pseudonymous clinical queue lived in src/middleware.ts's prefix table, so
   * any edit to its `matcher`, or a route that resolves outside it, would hand
   * every brief, risk grade, plan and deadline to any signed-in MEMBER, and
   * nothing in this file would have objected. Every API route this page drives
   * already carries its own STAFF_ROLES check for that reason; this is the page
   * catching up with its own endpoints.
   *
   * Redirected to /unauthorized rather than 404'd so a caller refused here gets
   * the same answer the middleware gives for a path they may not open -- two
   * different refusals for one address is how a real access problem gets read
   * as a broken link.
   */
  if (!STAFF_ROLES.includes(user.role)) redirect('/unauthorized')

  const selected = filterFrom((await searchParams).status)
  const all = await listQueue({})
  // One clock for the tiles and for every row, so the page cannot count a case
  // as overdue in a total and as in-time on its own line.
  const now = Date.now()

  // Counted off every case, not off the filtered view. These are the state of
  // the queue, and a tile reading "0 awaiting" because somebody was looking at
  // the withdrawn cases would be worse than no tile.
  const awaiting = all.filter((r) => r.status === 'PENDING').length
  const overdue = all.filter((r) => isOverdue(r, now)).length

  const reviews = selected ? all.filter((r) => r.status === selected) : all

  /*
   * What this viewer may do, from the same role lists the routes check. The
   * table renders a control only when this says so, so a STAFF reviewer is
   * never shown a release button that the release route would answer 401.
   * Cancel is every STAFF_ROLES viewer, which is everyone past the gate above;
   * it is still computed rather than assumed, so a change to that gate cannot
   * silently hand the control to somebody the route refuses.
   */
  const permissions = {
    cancel: STAFF_ROLES.includes(user.role),
    release: SUPERVISOR_ROLES.includes(user.role),
  }

  // Holder names only for a supervisor, and only for the claimed rows they
  // can actually release -- see describeHolders for why not for everybody.
  const holderLabels = permissions.release
    ? await describeHolders(
        reviews
          .filter((r) => r.status === 'CLAIMED' && r.reviewerId !== null)
          .map((r) => r.reviewerId as string)
      )
    : {}

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-mv-plum">Review queue</h1>
        <p className="mt-1 text-slate-500">
          Cases where a member has asked for a person to look at their situation, worst first.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <p className="text-sm font-medium text-slate-500">Awaiting a reviewer</p>
          <p className="mt-2 text-3xl font-bold text-slate-900">{awaiting}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <p className="text-sm font-medium text-slate-500">Past their deadline</p>
          {/*
            Bold and the word "overdue" carry this, not the colour: the same
            reason the table marks a breached row in words. A tile whose only
            difference at nine is that it went red says nothing in a screenshot
            or to a colour-blind reader.
          */}
          <p className={`mt-2 text-3xl font-bold ${overdue > 0 ? 'text-red-700' : 'text-slate-900'}`}>
            {overdue}
            {overdue > 0 ? <span className="ml-2 text-sm font-bold">OVERDUE</span> : null}
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Case queue</CardTitle>
          <CardDescription>
            Ordered by how the case was graded when the member asked, then by how soon it is owed.
            An urgent case is owed an answer within {SLA_MINUTES.URGENT} minutes.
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
          <QueueTable
            rows={reviews.map(forClient)}
            now={now}
            /*
              Resolved on the server from the session, never from the browser.
              It decides which claimed rows offer an answer box, and a value the
              client could choose would make that a suggestion rather than a
              fact -- though the complete endpoint still refuses anybody but the
              holder either way.
            */
            viewerId={user.id}
            reasonMinLength={REASON_MIN_LENGTH}
            feedbackMaxLength={FEEDBACK_MAX_LENGTH}
            permissions={permissions}
            transitionReasonMinLength={TRANSITION_REASON_MIN_LENGTH}
            transitionReasonMaxLength={TRANSITION_REASON_MAX_LENGTH}
            holderLabels={holderLabels}
            /*
              Worded off the filter rather than fixed. "No cases are awaiting
              review" printed under the Withdrawn tab would state something
              about the live queue that this view did not look at.
            */
            emptyMessage={
              selected ? 'No cases in this state.' : 'No cases are currently awaiting review.'
            }
          />

          <p className="mt-4 text-xs text-gray-500">
            This queue is worked under pseudonyms. Revealing a member&apos;s name needs a stated
            reason of at least {REASON_MIN_LENGTH} characters and is recorded against your account
            in an append-only log. Withdrawing a case
            {permissions.release ? ' or releasing a claim' : ''} needs a stated reason of at least{' '}
            {TRANSITION_REASON_MIN_LENGTH} characters and is recorded the same way.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}

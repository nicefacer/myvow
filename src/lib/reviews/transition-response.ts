import { NextResponse } from 'next/server'
import { type TransitionResult } from '@/lib/reviews/transitions'

/**
 * The half of the queue-moving endpoints that is the same in all of them.
 *
 * It lives here rather than being written four times because the routes must
 * agree on what a refusal looks like. Copies of this mapping drift -- one route
 * starts answering 403 where another answers 409, or one stops saying what the
 * case became -- and a reviewer's client then has to special-case which button
 * was pressed to understand what happened to a member's case.
 */

/**
 * Who counts as staff, for the whole review feature.
 *
 * This list had grown four copies in one feature area -- here, the escalations
 * route, the identity reveal and the queue listing -- which is three chances for
 * a new role to be added to the surface that lists cases and not to the one that
 * reveals a name, or the other way round.
 */
export const STAFF_ROLES = ['STAFF', 'ADMIN', 'SUPER_ADMIN']

/**
 * Who may take a case away from the reviewer holding it.
 *
 * Releasing a claim is the one queue action that is not offered to the person
 * doing the work. The columns it nulls are the only record that a named reviewer
 * opened a member's clinical case, so what keeps the act accountable is that a
 * supervisor had to be the one to perform it. Self-service release by the holder
 * would remove exactly that.
 */
export const SUPERVISOR_ROLES = ['ADMIN', 'SUPER_ADMIN']

function userIdWithRole(session: unknown, roles: readonly string[]): string | null {
  const user = (session as { user?: { id?: string; role?: string } } | null)?.user
  // Both the id and the role are required. The id is not decoration: it becomes
  // `reviewerId` on the row, and a session carrying a staff role but no id would
  // otherwise claim cases on behalf of nobody -- which the CHECK would then
  // reject as a 500 rather than as the sign-in problem it is.
  if (!user?.id) return null
  return roles.includes(user.role ?? '') ? user.id : null
}

/** The staff account making the request, or null if there isn't one. */
export function staffUserIdFrom(session: unknown): string | null {
  return userIdWithRole(session, STAFF_ROLES)
}

/** The supervisor making the request, or null if the caller is not one. */
export function supervisorUserIdFrom(session: unknown): string | null {
  return userIdWithRole(session, SUPERVISOR_ROLES)
}

/**
 * 401 for a signed-in member as well as for an anonymous caller, matching the
 * rest of the admin surface. A 403 would confirm to any member that the review
 * id they guessed names a real case.
 */
export function unauthorized(): NextResponse {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}

/**
 * The 500 these routes owe their callers when something below them breaks.
 *
 * Without it an exhausted connection pool falls through to Next's default error
 * page: no `{ error }` key, so the two existing clients -- which both read
 * `payload?.error` -- show a reviewer nothing at all, and no tagged line in the
 * server log to find the request by afterwards.
 *
 * The caught error itself is deliberately not logged, which differs from the
 * plainer `console.error('[tag]', error)` elsewhere in the admin surface and
 * matches what the identity reveal does instead. A failure on this path is a
 * failure against `human_reviews`, and Postgres quotes the offending row in a
 * constraint violation -- which on this table means `submittedSummary`, a
 * member's own account of their marriage in their own words, written into a log
 * file. What is recorded is the shape of the failure and the keys needed to find
 * the request again: neither the review id nor the staff id names a person.
 */
export function transitionFailed(
  action: string,
  reviewId: string,
  error: unknown
): NextResponse {
  console.error(`[reviews] ${action} failed`, {
    reviewId,
    error: (error as Error)?.name ?? 'unknown',
    code: (error as { code?: string })?.code ?? null,
  })
  return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
}

export function transitionResponse(result: TransitionResult): NextResponse {
  if (result.ok) return NextResponse.json(result.review)

  switch (result.reason) {
    case 'NOT_FOUND':
      return NextResponse.json({ error: 'No such review' }, { status: 404 })

    // 409 rather than 400 throughout: nothing is wrong with the request. The
    // case moved, or was never in a state this action applies to, and the
    // caller's next step is to re-read the queue rather than to fix a field.
    case 'ILLEGAL':
      return NextResponse.json({ error: result.message }, { status: 409 })

    // Also 409, and for the same reason: a member withdrawing their own case is
    // refused because a reviewer has since opened it, not because of who they
    // are. The same request a moment earlier would have succeeded, so the
    // caller's next step is to re-read the case rather than to sign in as
    // somebody else.
    case 'FORBIDDEN_FOR_ACTOR':
      return NextResponse.json({ error: result.message }, { status: 409 })

    case 'HELD_BY_ANOTHER':
      // `heldBy` is a staff user id, which every reader of this endpoint is
      // already staff and can resolve. It is there so a supervisor can find out
      // who to ask rather than having to go to the database.
      return NextResponse.json(
        { error: 'Another reviewer holds this case.', heldBy: result.heldBy },
        { status: 409 }
      )

    // 400, unlike everything above: this one IS a problem with the request, and
    // the caller's next step is to write a better reason, not to re-read the
    // queue. The routes check the same bounds first; this is the answer when a
    // caller reached the library some other way.
    case 'REASON_INVALID':
      return NextResponse.json({ error: result.message }, { status: 400 })

    case 'LOST_RACE':
      // The state is returned with the refusal so the client can redraw the row
      // instead of showing a reviewer a case they have just been told they do
      // not have.
      return NextResponse.json(
        {
          error: 'That case moved before this request landed. Reload the queue.',
          status: result.status,
        },
        { status: 409 }
      )
  }
}

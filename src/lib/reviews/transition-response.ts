import { NextResponse } from 'next/server'
import { type TransitionResult } from '@/lib/reviews/transitions'

/**
 * The half of the claim and complete endpoints that is the same in both.
 *
 * It lives here rather than being written twice because the two routes must
 * agree on what a refusal looks like. Two copies of this mapping drift -- one
 * route starts answering 403 where the other answers 409, or one stops saying
 * what the case became -- and a reviewer's client then has to special-case
 * which button was pressed to understand what happened to a member's case.
 */

export const STAFF_ROLES = ['STAFF', 'ADMIN', 'SUPER_ADMIN']

/**
 * The staff account making the request, or null if there isn't one.
 *
 * Both the id and the role are required. The id is not decoration: it becomes
 * `reviewerId` on the row, and a session carrying a staff role but no id would
 * otherwise claim cases on behalf of nobody -- which the CHECK would then
 * reject as a 500 rather than as the sign-in problem it is.
 */
export function staffUserIdFrom(session: unknown): string | null {
  const user = (session as { user?: { id?: string; role?: string } } | null)?.user
  if (!user?.id) return null
  return STAFF_ROLES.includes(user.role ?? '') ? user.id : null
}

/**
 * 401 for a signed-in member as well as for an anonymous caller, matching the
 * rest of the admin surface. A 403 would confirm to any member that the review
 * id they guessed names a real case.
 */
export function unauthorized(): NextResponse {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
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

    case 'HELD_BY_ANOTHER':
      // `heldBy` is a staff user id, which every reader of this endpoint is
      // already staff and can resolve. It is there so a supervisor can find out
      // who to ask rather than having to go to the database.
      return NextResponse.json(
        { error: 'Another reviewer holds this case.', heldBy: result.heldBy },
        { status: 409 }
      )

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

/**
 * The one authorisation check every curation route shares.
 *
 * Not merely signed in, and not merely an administrator of SOME church. A
 * church administrator has no business curating another congregation's
 * research subjects, and the library beneath these routes resolves every row
 * by (id AND churchId) for the same reason. Two layers, because this is the
 * boundary that keeps one congregation from quietly rewriting another's
 * teaching.
 *
 * Underscore-prefixed so Next's app router does not treat it as a route.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { canAdminister, membershipFor } from '@/lib/church/membership'

export async function requireChurchAdmin(
  churchId: string
): Promise<{ userId: string } | { error: NextResponse }> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const actor = await membershipFor(session.user.email, churchId)
  if (!actor || actor.status !== 'ACTIVE' || !canAdminister(actor.role)) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  }
  return { userId: actor.userId }
}

/** Turns a CurationError into its own status, and anything else into a 500. */
export function curationFailure(err: unknown): NextResponse {
  if (err && typeof err === 'object' && (err as { name?: string }).name === 'CurationError') {
    const e = err as { message: string; status: number }
    return NextResponse.json({ error: e.message }, { status: e.status })
  }
  // The message stays in the server log. A database error has no business in
  // a browser.
  console.error('[theology] curation failed', err instanceof Error ? err.message : err)
  return NextResponse.json({ error: 'That could not be saved. Please try again.' }, { status: 500 })
}

export async function jsonBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json()
    return (body ?? {}) as Record<string, unknown>
  } catch {
    throw Object.assign(new Error('Expected a JSON body.'), {
      name: 'CurationError',
      status: 400,
    })
  }
}

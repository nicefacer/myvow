/**
 * The authorisation every knowledge route shares.
 *
 * It lives here rather than being written eleven times because the routes have
 * to agree on what a refusal looks like and on who is allowed through. Copies
 * of a gate drift: one route starts admitting an EDITOR where another requires
 * an OWNER, and the rights grant then means whatever the route the client
 * happened to call decided it meant.
 *
 * Two gates, deliberately different in shape:
 *
 *   requireActor  -- a contributor's own person, resolved from the session to
 *                    an ACTIVE membership of THIS contributor. Not "signed in",
 *                    and not "acts for some contributor": a librarian at one
 *                    university has no business in another's archive.
 *
 *   requireStaff  -- a MyVow staff account, for review, verification and the
 *                    outreach programme. The same STAFF_ROLES the pastoral
 *                    review queue uses, imported rather than relisted.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { staffUserIdFrom } from '@/lib/reviews/transition-response'
import { actorFor, type ActorContext } from '@/lib/knowledge/contributor'

export function unauthorized(): NextResponse {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}

export function forbidden(message = 'Forbidden'): NextResponse {
  return NextResponse.json({ error: message }, { status: 403 })
}

export function notFound(): NextResponse {
  return NextResponse.json({ error: 'Not found' }, { status: 404 })
}

/** The signed-in user's id, or null. */
export async function signedInUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return null
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  return user?.id ?? null
}

/**
 * Resolves the caller's standing with one contributor.
 *
 * Answers 401 for an anonymous caller and 404 -- not 403 -- for a signed-in
 * one with no membership. A 403 would confirm to anybody who guessed a
 * contributor id that it names a real archive, and the id appears in no public
 * page, so there is nothing to be gained by confirming it.
 */
export async function requireActor(
  contributorId: string
): Promise<{ actor: ActorContext } | { error: NextResponse }> {
  const userId = await signedInUserId()
  if (!userId) return { error: unauthorized() }
  const actor = await actorFor(userId, contributorId)
  if (!actor) return { error: notFound() }
  return { actor }
}

/** The staff account making the request, or a 401. */
export async function requireStaff(): Promise<{ staffUserId: string } | { error: NextResponse }> {
  const session = await getServerSession(authOptions)
  const staffUserId = staffUserIdFrom(session)
  if (!staffUserId) return { error: unauthorized() }
  return { staffUserId }
}

/**
 * The 500 these routes owe their callers when something below them breaks.
 *
 * The message never carries the error: a Prisma message can echo the arguments
 * it was given, and those arguments here include a contributor's contact
 * details and the text of somebody's sermon.
 */
export function serverError(tag: string, err: unknown): NextResponse {
  const code = (err as { code?: unknown } | null)?.code
  const name = err instanceof Error ? err.name : typeof err
  console.error(`[knowledge] ${tag} failed`, { name, code })
  return NextResponse.json({ error: 'Something went wrong on our side. Please try again.' }, { status: 500 })
}

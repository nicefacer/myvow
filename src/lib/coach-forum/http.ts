/**
 * HTTP plumbing for the coach-forum routes. Reuses the course-builder actor /
 * rate-limit / parse helpers, maps ForumError onto status codes, and resolves
 * the two entry points every route needs: the owner's forum (coach management)
 * and a viewer's role in a given forum (participation).
 */
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { handle as baseHandle, HttpError, requireActor } from '@/lib/course-builder/http'
import { ForumError } from './posts'
import { ownerForumFor, viewerRoleFor, canView, type ForumRole } from './access'

export { HttpError, requireActor, limitWrites, parseBody } from '@/lib/course-builder/http'

/** Wrap a handler so a ForumError becomes its HTTP status. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  return baseHandle(async () => {
    try {
      return await fn()
    } catch (err) {
      if (err instanceof ForumError) {
        return NextResponse.json({ error: err.message }, { status: err.status })
      }
      throw err
    }
  })
}

/** The signed-in coach's own forum (created lazily). 403 if they are not a coach. */
export async function requireOwnerForum(): Promise<{ userId: string; forumId: string }> {
  const actor = await requireActor()
  const forum = await ownerForumFor(actor.userId)
  if (!forum) throw new HttpError(403, 'You do not have a coach forum.')
  return { userId: actor.userId, forumId: forum.id }
}

/**
 * The caller and their role in a forum they may at least view. 404 for a forum
 * that does not exist or that the caller cannot see (a stranger or banned
 * member), so a forum id is never confirmed to someone with no access.
 */
export async function requireForumViewer(
  forumId: string
): Promise<{ userId: string; role: ForumRole }> {
  const actor = await requireActor()
  const role = await viewerRoleFor(forumId, actor.userId)
  const forum = await prisma.coachForum.findUnique({ where: { id: forumId }, select: { isActive: true } })
  if (!forum || !canView(role, forum)) throw new HttpError(404, 'Forum not found.')
  return { userId: actor.userId, role }
}

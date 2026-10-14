import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { handle, requireOwnerForum, requireActor, limitWrites, parseBody, HttpError } from '@/lib/coach-forum/http'

export const dynamic = 'force-dynamic'

const attachSchema = z.object({ mediaObjectId: z.string().uuid() })

/**
 * POST /api/coach/forum/logo -- record a completed upload as the forum logo.
 * The upload itself goes through /api/media/uploads (purpose
 * coach-forum-logo, scopeId = the forum id) and .../complete; this only links
 * the finished MediaObject to the coach's own forum. The object must be READY,
 * owned by the caller, and uploaded for THIS forum, else 404.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-forum')
    const { userId, forumId } = await requireOwnerForum()
    const input = await parseBody(req, attachSchema)
    const media = await prisma.mediaObject.findUnique({
      where: { id: input.mediaObjectId },
      select: { ownerUserId: true, purpose: true, scopeId: true, status: true },
    })
    if (
      !media ||
      media.ownerUserId !== userId ||
      media.purpose !== 'coach-forum-logo' ||
      media.scopeId !== forumId.toLowerCase() ||
      media.status !== 'READY'
    ) {
      throw new HttpError(404, 'Upload not found.')
    }
    const forum = await prisma.coachForum.update({
      where: { id: forumId },
      data: { logoMediaId: input.mediaObjectId },
    })
    return NextResponse.json({ forum })
  })
}

/** DELETE /api/coach/forum/logo -- remove the logo (the stored object is left for GC). */
export async function DELETE() {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-forum')
    const { forumId } = await requireOwnerForum()
    const forum = await prisma.coachForum.update({ where: { id: forumId }, data: { logoMediaId: null } })
    return NextResponse.json({ forum })
  })
}

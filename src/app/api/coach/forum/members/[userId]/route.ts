import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerForum, requireActor, limitWrites, parseBody } from '@/lib/coach-forum/http'
import { setMemberStatus, removeMember } from '@/lib/coach-forum/forum'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ userId: string }> }

const patchSchema = z.object({ status: z.enum(['ACTIVE', 'BANNED']) })

/** PATCH /api/coach/forum/members/[userId] — ban or unban. */
export async function PATCH(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-forum')
    const { forumId } = await requireOwnerForum()
    const { userId } = await params
    const { status } = await parseBody(req, patchSchema)
    const member = await setMemberStatus(forumId, userId, status)
    return NextResponse.json({ member })
  })
}

/** DELETE /api/coach/forum/members/[userId] — remove from the forum. */
export async function DELETE(_req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-forum')
    const { forumId } = await requireOwnerForum()
    const { userId } = await params
    await removeMember(forumId, userId)
    return NextResponse.json({ ok: true })
  })
}

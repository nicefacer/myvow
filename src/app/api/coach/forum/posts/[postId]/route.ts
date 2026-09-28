import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireOwnerForum, requireActor, limitWrites, parseBody } from '@/lib/coach-forum/http'
import { approvePost, deletePost, setPinned } from '@/lib/coach-forum/forum'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ postId: string }> }

const patchSchema = z.object({
  approve: z.boolean().optional(),
  isPinned: z.boolean().optional(),
})

/** PATCH /api/coach/forum/posts/[postId] — approve and/or pin (owner only). */
export async function PATCH(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-forum')
    const { forumId } = await requireOwnerForum()
    const { postId } = await params
    const body = await parseBody(req, patchSchema)
    if (body.approve) await approvePost(forumId, postId)
    if (body.isPinned !== undefined) await setPinned(forumId, postId, body.isPinned)
    return NextResponse.json({ ok: true })
  })
}

/** DELETE /api/coach/forum/posts/[postId] — remove a post (owner only). */
export async function DELETE(_req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-forum')
    const { forumId } = await requireOwnerForum()
    const { postId } = await params
    await deletePost(forumId, postId)
    return NextResponse.json({ ok: true })
  })
}

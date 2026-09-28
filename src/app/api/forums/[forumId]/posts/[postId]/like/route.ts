import { NextResponse } from 'next/server'
import { handle, requireActor, limitWrites } from '@/lib/coach-forum/http'
import { toggleLike } from '@/lib/coach-forum/posts'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ forumId: string; postId: string }> }

/** POST /api/forums/[forumId]/posts/[postId]/like — toggle the caller's like. */
export async function POST(_req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-forum-post', 120)
    const { forumId, postId } = await params
    const result = await toggleLike(forumId, postId, actor.userId)
    return NextResponse.json(result)
  })
}

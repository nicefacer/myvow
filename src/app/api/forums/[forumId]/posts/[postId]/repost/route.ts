import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireActor, limitWrites, parseBody } from '@/lib/coach-forum/http'
import { repost } from '@/lib/coach-forum/posts'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ forumId: string; postId: string }> }

const schema = z.object({ comment: z.string().trim().max(4000).optional() })

/** POST /api/forums/[forumId]/posts/[postId]/repost */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-forum-post', 60)
    const { forumId, postId } = await params
    const { comment } = await parseBody(req, schema)
    const post = await repost(forumId, postId, actor.userId, comment ?? '')
    return NextResponse.json({ post }, { status: 201 })
  })
}

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireActor, limitWrites, parseBody } from '@/lib/coach-forum/http'
import { createComment } from '@/lib/coach-forum/posts'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ forumId: string; postId: string }> }

const schema = z.object({ content: z.string().trim().min(1).max(4000) })

/** POST /api/forums/[forumId]/posts/[postId]/comments */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-forum-post', 60)
    const { forumId, postId } = await params
    const { content } = await parseBody(req, schema)
    const comment = await createComment(forumId, postId, actor.userId, content)
    return NextResponse.json({ comment }, { status: 201 })
  })
}

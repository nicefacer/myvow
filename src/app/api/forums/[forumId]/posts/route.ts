import { NextResponse } from 'next/server'
import { z } from 'zod'
import { handle, requireForumViewer, requireActor, limitWrites, parseBody } from '@/lib/coach-forum/http'
import { listPosts, createPost } from '@/lib/coach-forum/posts'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ forumId: string }> }

/** GET /api/forums/[forumId]/posts — the feed for a member or the owner. */
export async function GET(req: Request, { params }: Params) {
  return handle(async () => {
    const { forumId } = await params
    const { userId } = await requireForumViewer(forumId)
    const categoryId = new URL(req.url).searchParams.get('categoryId') ?? undefined
    const posts = await listPosts(forumId, userId, { categoryId })
    return NextResponse.json({ posts })
  })
}

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(10000),
  categoryId: z.string().trim().max(64).nullable().optional(),
})

/** POST /api/forums/[forumId]/posts — create a post (membership enforced in lib). */
export async function POST(req: Request, { params }: Params) {
  return handle(async () => {
    const actor = await requireActor()
    limitWrites(actor, 'coach-forum-post', 60)
    const { forumId } = await params
    const input = await parseBody(req, createSchema)
    const post = await createPost(forumId, actor.userId, {
      title: input.title,
      content: input.content,
      categoryId: input.categoryId ?? null,
    })
    return NextResponse.json({ post }, { status: 201 })
  })
}

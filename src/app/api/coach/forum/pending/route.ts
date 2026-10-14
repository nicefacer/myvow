import { NextResponse } from 'next/server'
import { handle, requireOwnerForum } from '@/lib/coach-forum/http'
import { listPendingPosts } from '@/lib/coach-forum/forum'

export const dynamic = 'force-dynamic'

/** GET /api/coach/forum/pending — the coach's moderation queue. */
export async function GET() {
  return handle(async () => {
    const { forumId } = await requireOwnerForum()
    return NextResponse.json({ posts: await listPendingPosts(forumId) })
  })
}

import { NextResponse } from 'next/server'
import { handle, requireForumViewer } from '@/lib/coach-forum/http'
import { searchPosts, autocompletePosts } from '@/lib/coach-forum/search'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ forumId: string }> }

/**
 * GET /api/forums/[forumId]/search?q=...&autocomplete=1
 * Members and the owner search their forum; autocomplete returns title hints.
 */
export async function GET(req: Request, { params }: Params) {
  return handle(async () => {
    const { forumId } = await params
    await requireForumViewer(forumId)
    const url = new URL(req.url)
    const q = url.searchParams.get('q') ?? ''
    if (url.searchParams.get('autocomplete') === '1') {
      return NextResponse.json({ suggestions: await autocompletePosts(forumId, q) })
    }
    return NextResponse.json({ results: await searchPosts(forumId, q) })
  })
}

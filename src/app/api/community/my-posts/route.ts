import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

/**
 * Task 9: `GET /api/community/my-posts?cursor=` -- the caller's own posts
 * across every room, newest first, with engagement counts. Scoped strictly
 * to `userId = caller` and `deletedAt: null`; a soft-deleted own post never
 * appears here, same posture as a room read. `likeCount`/`repostCount` are
 * the denormalised counters already kept in sync at write time (see
 * CovenantCommunityPost in prisma/schema.prisma); `commentCount` is a live
 * filtered `_count` over non-deleted comments only.
 *
 * Cursor pagination: request PAGE_SIZE + 1 rows; if that extra row comes
 * back, drop it and point `nextCursor` at the last kept row's id.
 */

const PAGE_SIZE = 20

export async function GET(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const actor = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const url = new URL(req.url)
  const cursor = url.searchParams.get('cursor') || undefined

  const rows = await prisma.covenantCommunityPost.findMany({
    where: { userId: actor.id, deletedAt: null },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: PAGE_SIZE + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      room: { select: { name: true } },
      _count: { select: { comments: { where: { deletedAt: null } } } },
    },
  })

  const hasMore = rows.length > PAGE_SIZE
  const page = hasMore ? rows.slice(0, PAGE_SIZE) : rows
  const nextCursor = hasMore ? page[page.length - 1].id : null

  const posts = page.map((p) => ({
    id: p.id,
    roomId: p.roomId,
    roomName: p.room.name,
    title: p.title,
    snippet: p.content.slice(0, 140),
    likeCount: p.likeCount,
    repostCount: p.repostCount,
    commentCount: p._count.comments,
    moderationStatus: p.moderationStatus,
    createdAt: p.createdAt,
  }))

  return NextResponse.json({ posts, nextCursor })
}

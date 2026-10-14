import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { listRooms, isBanned } from '@/lib/community/rooms'
import { searchCommunityPosts, autocompleteCommunityPosts } from '@/lib/community/search'

/**
 * Task 8: `GET /api/community/search?q=&roomId=&autocomplete=1`.
 *
 * With `roomId`, the search is scoped to that one room -- but only after
 * confirming the room is active and the caller isn't banned from it; either
 * failure looks like an unknown room (404), the same posture the rest of
 * the community API uses for a room the caller cannot see into. Without
 * `roomId`, the search is bounded to every room the caller can currently
 * see (listRooms() already excludes inactive rooms) minus any room the
 * caller is banned from -- the room-scoped branch above already ban-checks
 * via isBanned(), so the global branch must exclude the same rooms too.
 */

const SEARCH_LIMIT = 30
const AUTOCOMPLETE_LIMIT = 6

export async function GET(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const actor = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const url = new URL(req.url)
  const q = url.searchParams.get('q') ?? ''
  const roomId = url.searchParams.get('roomId') || undefined
  const autocomplete = url.searchParams.get('autocomplete') === '1'

  let scope: { roomId?: string; roomIds?: string[] }
  if (roomId) {
    const room = await prisma.covenantCommunityRoom.findUnique({
      where: { id: roomId },
      select: { activeStatus: true },
    })
    if (!room || !room.activeStatus) return NextResponse.json({ error: 'Room not found' }, { status: 404 })
    if (await isBanned(roomId, actor.id)) return NextResponse.json({ error: 'Room not found' }, { status: 404 })
    scope = { roomId }
  } else {
    const rooms = await listRooms()
    const bans = await prisma.covenantCommunityRoomBan.findMany({
      where: { userId: actor.id },
      select: { roomId: true },
    })
    const bannedRoomIds = new Set(bans.map((b) => b.roomId))
    scope = { roomIds: rooms.map((r) => r.id).filter((id) => !bannedRoomIds.has(id)) }
  }

  if (autocomplete) {
    const suggestions = await autocompleteCommunityPosts(q, scope, AUTOCOMPLETE_LIMIT)
    return NextResponse.json({ suggestions })
  }

  const results = await searchCommunityPosts(q, scope, SEARCH_LIMIT)
  return NextResponse.json({ results })
}

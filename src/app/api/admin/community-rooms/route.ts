import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { createRoom } from '@/lib/community/rooms'

/**
 * Room administration (Slice 13). ADMIN/SUPER_ADMIN only -- a room manager
 * (see canModerateRoom in @/lib/community/access) moderates content inside
 * their room but does not create/rename/deactivate rooms or assign other
 * managers; that stays with platform staff.
 */
async function requireAdmin() {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) return null
  return user
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(1000),
  managerId: z.string().trim().min(1).nullable().optional(),
  iconKey: z.string().trim().min(1).max(120).nullable().optional(),
})

export async function GET() {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // The admin console needs manager identity and a post count per room, which
  // the plain listRooms() (shared with the member-facing search route) does
  // not fetch -- querying directly here keeps that public path from paying
  // for a join it doesn't need.
  const rooms = await prisma.covenantCommunityRoom.findMany({
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    include: {
      manager: { select: { id: true, firstName: true, lastName: true, email: true } },
      _count: { select: { posts: true } },
    },
  })
  return NextResponse.json({ rooms })
}

export async function POST(req: Request) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 }
    )
  }

  if (parsed.data.managerId) {
    const manager = await prisma.user.findUnique({ where: { id: parsed.data.managerId }, select: { id: true } })
    if (!manager) return NextResponse.json({ error: 'Manager not found' }, { status: 404 })
  }

  const room = await createRoom(parsed.data)
  return NextResponse.json({ room }, { status: 201 })
}

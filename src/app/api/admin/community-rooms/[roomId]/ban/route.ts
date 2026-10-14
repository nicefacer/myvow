import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { banFromRoom, unbanFromRoom } from '@/lib/community/rooms'

async function requireAdmin() {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) return null
  return user
}

const banSchema = z.object({
  userId: z.string().trim().min(1),
  reason: z.string().trim().min(1).max(500).optional(),
})
const unbanSchema = z.object({ userId: z.string().trim().min(1) })

type Params = { params: Promise<{ roomId: string }> }

export async function POST(req: Request, { params }: Params) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { roomId } = await params
  const room = await prisma.covenantCommunityRoom.findUnique({ where: { id: roomId }, select: { id: true } })
  if (!room) return NextResponse.json({ error: 'Room not found' }, { status: 404 })

  const parsed = banSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 }
    )
  }

  const member = await prisma.user.findUnique({ where: { id: parsed.data.userId }, select: { id: true } })
  if (!member) return NextResponse.json({ error: 'User not found' }, { status: 404 })

  await banFromRoom(roomId, parsed.data.userId, admin.id, parsed.data.reason)
  return NextResponse.json({ ok: true }, { status: 201 })
}

export async function DELETE(req: Request, { params }: Params) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { roomId } = await params
  const room = await prisma.covenantCommunityRoom.findUnique({ where: { id: roomId }, select: { id: true } })
  if (!room) return NextResponse.json({ error: 'Room not found' }, { status: 404 })

  const parsed = unbanSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request' },
      { status: 400 }
    )
  }

  await unbanFromRoom(roomId, parsed.data.userId)
  return NextResponse.json({ ok: true })
}

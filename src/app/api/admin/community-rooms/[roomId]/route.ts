import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { updateRoom } from '@/lib/community/rooms'

async function requireAdmin() {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) return null
  return user
}

const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(1000),
    iconKey: z.string().trim().min(1).max(120).nullable(),
    position: z.number().int().min(0),
    activeStatus: z.boolean(),
    managerId: z.string().trim().min(1).nullable(),
  })
  .partial()

type Params = { params: Promise<{ roomId: string }> }

/** Rename, reorder, deactivate/reactivate, re-icon, or reassign a room's manager. */
export async function PATCH(req: Request, { params }: Params) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { roomId } = await params
  const room = await prisma.covenantCommunityRoom.findUnique({ where: { id: roomId }, select: { id: true } })
  if (!room) return NextResponse.json({ error: 'Room not found' }, { status: 404 })

  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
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

  const updated = await updateRoom(roomId, parsed.data)
  return NextResponse.json({ room: updated })
}

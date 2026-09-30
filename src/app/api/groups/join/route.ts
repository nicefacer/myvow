import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { ensureGroupConversation } from '@/lib/groups/chat'

const bodySchema = z.object({ inviteCode: z.string().min(1) })

/** The WhatsApp-style join: redeem an invite code to become a member. */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'An invite code is required.' }, { status: 400 })

  const group = await prisma.group.findUnique({
    where: { inviteCode: parsed.data.inviteCode.trim() },
    select: { id: true, name: true },
  })
  if (!group) return NextResponse.json({ error: 'That invite code was not recognised.' }, { status: 404 })

  await prisma.groupMembership.upsert({
    where: { groupId_userId: { groupId: group.id, userId: user.id } },
    update: {},
    create: { groupId: group.id, userId: user.id, role: 'MEMBER' },
  })

  // Slice 15b: joining a group adds the member to its chat conversation.
  await ensureGroupConversation(group.id)

  return NextResponse.json({ group })
}

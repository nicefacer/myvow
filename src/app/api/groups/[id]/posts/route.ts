import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { moderateCommunityContent } from '@/lib/ai/agents'

const bodySchema = z.object({ content: z.string().min(1).max(3000), isAnonymous: z.boolean().optional() })

/** POST a post into a group's feed -- member-only. Same moderation agent as the Village. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const membership = await prisma.groupMembership.findUnique({
    where: { groupId_userId: { groupId: id, userId: user.id } },
  })
  if (!membership) return NextResponse.json({ error: 'You are not a member of this group.' }, { status: 403 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'A post cannot be empty.' }, { status: 400 })

  const moderation = await moderateCommunityContent({ content: parsed.data.content })

  const post = await prisma.groupPost.create({
    data: {
      groupId: id,
      authorId: user.id,
      content: parsed.data.content,
      isAnonymous: parsed.data.isAnonymous ?? false,
      moderationStatus: moderation.status,
      moderationFlag: moderation.status !== 'APPROVED' ? moderation.reason ?? null : null,
    },
    select: { id: true, moderationStatus: true, createdAt: true },
  })

  return NextResponse.json({ post }, { status: 201 })
}

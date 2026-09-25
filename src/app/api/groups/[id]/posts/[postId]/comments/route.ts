import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

const bodySchema = z.object({ content: z.string().min(1).max(2000) })

/** POST a comment on a group post -- member-only. */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string; postId: string }> }
) {
  const { id, postId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const membership = await prisma.groupMembership.findUnique({
    where: { groupId_userId: { groupId: id, userId: user.id } },
  })
  if (!membership) return NextResponse.json({ error: 'You are not a member of this group.' }, { status: 403 })

  const post = await prisma.groupPost.findUnique({ where: { id: postId }, select: { groupId: true } })
  if (!post || post.groupId !== id) return NextResponse.json({ error: 'Post not found' }, { status: 404 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'A comment cannot be empty.' }, { status: 400 })

  const comment = await prisma.groupComment.create({
    data: { postId, authorId: user.id, content: parsed.data.content },
    select: { id: true, createdAt: true },
  })

  return NextResponse.json({ comment }, { status: 201 })
}

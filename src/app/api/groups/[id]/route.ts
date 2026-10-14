import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getIdentities } from '@/lib/identity'
import { ensureGroupConversation } from '@/lib/groups/chat'
import { friendsInGroup } from '@/lib/groups/social'

/** GET the group's own feed -- member-only. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const membership = await prisma.groupMembership.findUnique({
    where: { groupId_userId: { groupId: id, userId: user.id } },
  })
  if (!membership) return NextResponse.json({ error: 'You are not a member of this group.' }, { status: 403 })

  const group = await prisma.group.findUnique({
    where: { id },
    include: {
      posts: {
        where: { moderationStatus: 'APPROVED' },
        orderBy: { createdAt: 'desc' },
        include: { comments: { orderBy: { createdAt: 'asc' } }, _count: { select: { comments: true } } },
      },
      memberships: { orderBy: { joinedAt: 'asc' }, select: { userId: true, role: true } },
      _count: { select: { memberships: true } },
    },
  })
  if (!group) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Slice 15b: opening a group lazily creates its chat conversation (legacy
  // groups have none yet) and returns its id for the Chat tab.
  // A chat-setup failure must not take the whole group (and its posts) down:
  // degrade to no conversationId, which the UI renders as "Chat is not available".
  let conversationId: string | undefined
  try {
    conversationId = await ensureGroupConversation(group.id)
  } catch (err) {
    console.error('[groups] ensureGroupConversation failed', group.id, err)
  }

  // Slice 15c-2: count-only "N of your friends are here". A failure degrades to 0.
  let friendsHere = 0
  try {
    friendsHere = await friendsInGroup(group.id, user.id)
  } catch (err) {
    console.error('[groups] friendsInGroup failed', group.id, err)
  }

  const identities = await getIdentities([
    ...group.memberships.map((m) => m.userId),
    ...group.posts.map((p) => p.authorId),
    ...group.posts.flatMap((p) => p.comments.map((c) => c.authorId)),
  ])
  const nameFor = (userId: string, anon = false) =>
    anon ? 'Anonymous' : identities.get(userId)?.firstName ?? 'A member'

  return NextResponse.json({
    group: {
      id: group.id,
      name: group.name,
      description: group.description,
      inviteCode: group.inviteCode,
      isOwner: membership.role === 'OWNER',
      memberCount: group._count.memberships,
      friendsInGroup: friendsHere,
      conversationId,
      members: group.memberships.map((m) => ({
        userId: m.userId,
        name: identities.get(m.userId)?.firstName ?? 'A member',
        role: m.role,
        isMe: m.userId === user.id,
      })),
      posts: group.posts.map((p) => ({
        id: p.id,
        content: p.content,
        author: nameFor(p.authorId, p.isAnonymous),
        createdAt: p.createdAt,
        comments: p.comments.map((c) => ({
          id: c.id,
          content: c.content,
          author: nameFor(c.authorId),
          createdAt: c.createdAt,
        })),
      })),
    },
  })
}

/** DELETE the group -- owner only. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const membership = await prisma.groupMembership.findUnique({
    where: { groupId_userId: { groupId: id, userId: user.id } },
  })
  if (!membership || membership.role !== 'OWNER') {
    return NextResponse.json({ error: 'Only the group owner can delete it.' }, { status: 403 })
  }

  await prisma.group.delete({ where: { id } })
  return NextResponse.json({ deleted: true })
}

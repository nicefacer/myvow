import { NextRequest, NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { z } from 'zod'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { getIdentities } from '@/lib/identity'
import { isBlockedEither } from '@/lib/social/block'
import { notifyDirectMessage } from '@/lib/notifications/emit'

/**
 * Friend chat (Slice 5 item 5): 1:1 and small-group text, async. Reuses the
 * existing generic Conversation/ConversationParticipant/Message models
 * (already keyed on User, not coach-specific despite living under
 * /api/coach/messages today) rather than adding new schema -- this route
 * mirrors that one's logic exactly, generalised to more than one recipient
 * for a small-group chat start.
 */

const sendSchema = z.object({
  conversationId: z.string().min(1),
  body: z.string().trim().min(1).max(4000),
})

const startSchema = z.object({
  recipientIds: z.array(z.string().min(1)).min(1).max(20),
  subject: z.string().trim().max(160).optional(),
  body: z.string().trim().min(1).max(4000),
})

/** Conversations the signed-in user takes part in, newest activity first. */
export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const userId = (session.user as any).id as string

  const conversations = await prisma.conversation.findMany({
    where: { participants: { some: { userId } } },
    orderBy: { lastMessageAt: 'desc' },
    take: 50,
    include: {
      participants: { include: { user: { select: { id: true, avatar: true } } } },
      messages: { orderBy: { createdAt: 'desc' }, take: 1 },
    },
  })

  const identities = await getIdentities(conversations.flatMap((c) => c.participants.map((p) => p.userId)))

  return NextResponse.json({
    conversations: conversations.map((c) => ({
      ...c,
      participants: c.participants.map((p) => ({
        ...p,
        user: { ...p.user, firstName: identities.get(p.userId)?.firstName ?? null },
      })),
    })),
  })
}

/** Send into an existing conversation. */
export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const userId = (session.user as any).id as string

  const ip = rateLimitIp(request.headers)
  const { success } = rateLimit({ key: `friend-chat:${userId}:${ip}`, limit: 60, windowMs: 60_000 })
  if (!success) return NextResponse.json({ error: 'Slow down a moment.' }, { status: 429 })

  const parsed = sendSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'A message body is required.' }, { status: 400 })

  const membership = await prisma.conversationParticipant.findUnique({
    where: { conversationId_userId: { conversationId: parsed.data.conversationId, userId } },
  })
  if (!membership) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 })

  // Slice 15b: a 1:1 (non-group, exactly two participants) conversation is
  // closed to a blocked pair, in either direction. Same 404 as the membership
  // check so a block is not an oracle. Group conversations are unaffected.
  const convo = await prisma.conversation.findUnique({
    where: { id: parsed.data.conversationId },
    select: { groupId: true, participants: { select: { userId: true } } },
  })
  if (!convo) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 })
  if (convo.groupId === null && convo.participants.length === 2) {
    const other = convo.participants.find((p) => p.userId !== userId)
    if (!other || (await isBlockedEither(userId, other.userId))) {
      return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 })
    }
  }

  const [message] = await prisma.$transaction([
    prisma.message.create({
      data: { conversationId: parsed.data.conversationId, senderId: userId, body: parsed.data.body },
    }),
    prisma.conversation.update({ where: { id: parsed.data.conversationId }, data: { lastMessageAt: new Date() } }),
    prisma.conversationParticipant.update({
      where: { conversationId_userId: { conversationId: parsed.data.conversationId, userId } },
      data: { lastReadAt: new Date() },
    }),
  ])

  // Slice 25b: tell the other person, coalesced per conversation. Never throws.
  await notifyDirectMessage(parsed.data.conversationId, userId)
  return NextResponse.json({ message }, { status: 201 })
}

/** Start a new 1:1 or small-group conversation. */
export async function PUT(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const userId = (session.user as any).id as string

  const parsed = startSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'At least one recipient and a message are required.' }, { status: 400 })
  }

  const recipientIds = [...new Set(parsed.data.recipientIds)].filter((id) => id !== userId)
  if (recipientIds.length === 0) {
    return NextResponse.json({ error: 'You cannot message yourself.' }, { status: 400 })
  }

  const recipients = await prisma.user.findMany({ where: { id: { in: recipientIds } }, select: { id: true } })
  if (recipients.length !== recipientIds.length) {
    return NextResponse.json({ error: 'One or more recipients were not found.' }, { status: 404 })
  }

  // Slice 15b: if ANY recipient is blocked in either direction, reject the whole
  // start with the same uniform 404 (never silently drop recipients).
  for (const id of recipientIds) {
    if (await isBlockedEither(userId, id)) {
      return NextResponse.json({ error: 'One or more recipients were not found.' }, { status: 404 })
    }
  }

  const conversation = await prisma.conversation.create({
    data: {
      subject: parsed.data.subject || null,
      participants: { create: [{ userId }, ...recipientIds.map((id) => ({ userId: id }))] },
      messages: { create: [{ senderId: userId, body: parsed.data.body }] },
    },
    include: { messages: true },
  })

  return NextResponse.json({ conversation }, { status: 201 })
}

import { NextRequest, NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { z } from 'zod'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { getIdentities } from '@/lib/identity'
import { isBlockedEither } from '@/lib/social/block'
import { ownsCoachProfile } from '@/lib/coach-chat/threads'
import { recordThreadTiming } from '@/lib/presence/response-time'
import { notifyDirectMessage } from '@/lib/notifications/emit'

const sendSchema = z.object({
  conversationId: z.string().min(1),
  body: z.string().trim().min(1).max(4000),
})

const startSchema = z.object({
  recipientId: z.string().min(1),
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
      participants: {
        // Names are not joined off User -- they live in the sealed identity
        // record and are merged in below. Only the non-identity fields come
        // from the relation, so this survives the plaintext drop.
        include: { user: { select: { id: true, avatar: true } } },
      },
      messages: { orderBy: { createdAt: 'desc' }, take: 1 },
    },
  })

  // Both parties to a conversation are entitled to each other's name, so this
  // is a straight resolve rather than an audited reveal.
  const identities = await getIdentities(
    conversations.flatMap((c) => c.participants.map((p) => p.userId))
  )

  const withNames = conversations.map((c) => ({
    ...c,
    participants: c.participants.map((p) => {
      const identity = identities.get(p.userId)
      return {
        ...p,
        user: {
          ...p.user,
          firstName: identity?.firstName ?? null,
          lastName: identity?.lastName ?? null,
        },
      }
    }),
  }))

  return NextResponse.json({ conversations: withNames })
}

/** Send into an existing conversation. */
export async function POST(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const userId = (session.user as any).id as string
  const ip = rateLimitIp(request.headers)
  const { success } = rateLimit({ key: `messages:${userId}:${ip}`, limit: 60, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Slow down a moment.' }, { status: 429 })
  }

  const parsed = sendSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'A message body is required.' }, { status: 400 })
  }

  // Membership check — you can only post into a conversation you are in.
  const membership = await prisma.conversationParticipant.findUnique({
    where: { conversationId_userId: { conversationId: parsed.data.conversationId, userId } },
  })
  if (!membership) {
    return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 })
  }

  // Slice 15b: a 1:1 (non-group, exactly two participants) conversation is
  // closed to a blocked pair, in either direction. Same 404 as the membership
  // check so a block is not an oracle. Group / 3+ party conversations are exempt.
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

  // One `at` for every write, so the timestamps agree rather than drifting.
  const at = new Date()
  const { conversationId } = parsed.data
  const message = await prisma.$transaction(async (tx) => {
    const created = await tx.message.create({
      data: { conversationId, senderId: userId, body: parsed.data.body },
    })
    await tx.conversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: at },
    })
    await tx.conversationParticipant.update({
      where: { conversationId_userId: { conversationId, userId } },
      data: { lastReadAt: at },
    })
    // Response time: the sender is "the coach" when she owns a CoachProfile --
    // the same rule postMessage uses for the storefront chat. Recorded in THIS
    // transaction, so a reply can never be saved without its timing.
    await recordThreadTiming(tx, conversationId, await ownsCoachProfile(tx, userId), at)
    return created
  })

  // Slice 25b: tell the other person, coalesced per conversation. Never throws.
  await notifyDirectMessage(conversationId, userId)
  return NextResponse.json({ message }, { status: 201 })
}

/** Start a new conversation with one other person. */
export async function PUT(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const userId = (session.user as any).id as string
  const parsed = startSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'A recipient and message are required.' }, { status: 400 })
  }

  const { recipientId, subject, body } = parsed.data
  if (recipientId === userId) {
    return NextResponse.json({ error: 'You cannot message yourself.' }, { status: 400 })
  }

  const recipient = await prisma.user.findUnique({ where: { id: recipientId }, select: { id: true } })
  if (!recipient) {
    return NextResponse.json({ error: 'Recipient not found.' }, { status: 404 })
  }

  // Slice 15b: a blocked pair (either direction) cannot start a conversation.
  // Same uniform 404 as a missing recipient so a block is not an oracle.
  if (await isBlockedEither(userId, recipientId)) {
    return NextResponse.json({ error: 'Recipient not found.' }, { status: 404 })
  }

  const conversation = await prisma.conversation.create({
    data: {
      subject: subject || null,
      participants: { create: [{ userId }, { userId: recipientId }] },
      messages: { create: [{ senderId: userId, body }] },
    },
    include: { messages: true },
  })

  return NextResponse.json({ conversation }, { status: 201 })
}

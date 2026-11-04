/**
 * Slice 15b: unified conversation messages API (polling). Serves group chat
 * now and 1:1 chat later, keyed by conversation id.
 *
 * Fail-closed: the caller must be a ConversationParticipant, else 404 (never
 * 403, so conversation ids cannot be probed). The participant check runs
 * before any media check.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextRequest, NextResponse } from 'next/server'
import { rateLimitIp } from '@/lib/security/client-ip'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { assertChatMedia } from '@/lib/chat/media'
import { isBlockedEither } from '@/lib/social/block'
import { notifyDirectMessage } from '@/lib/notifications/emit'

const PAGE_SIZE = 50
const ISO_LIKE = /^\d{4}-\d{2}-\d{2}T/

const sendSchema = z.object({
  kind: z.enum(['TEXT', 'IMAGE', 'VIDEO', 'AUDIO', 'VOICE']),
  body: z.string().trim().max(4000).optional(),
  attachmentMediaId: z.string().min(1).max(200).optional(),
})

async function resolveUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions)
  if (!session?.user) return null
  const id = (session.user as { id?: string }).id
  if (id) return id
  const email = session.user.email
  if (!email) return null
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  return user?.id ?? null
}

async function isParticipant(conversationId: string, userId: string): Promise<boolean> {
  const row = await prisma.conversationParticipant.findUnique({
    where: { conversationId_userId: { conversationId, userId } },
    select: { id: true },
  })
  return Boolean(row)
}

/**
 * A 1:1 (non-group, exactly two participants) conversation is closed to a
 * blocked pair. Group conversations are unaffected.
 */
async function isBlockedDirect(conversationId: string, userId: string): Promise<boolean> {
  const convo = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { groupId: true, participants: { select: { userId: true } } },
  })
  if (!convo) return true
  if (convo.groupId !== null) return false
  if (convo.participants.length !== 2) return false
  const other = convo.participants.find((p) => p.userId !== userId)
  if (!other) return true
  return isBlockedEither(userId, other.userId)
}

const notFound = () => NextResponse.json({ error: 'Conversation not found.' }, { status: 404 })

type MessageRow = {
  id: string
  senderId: string
  kind: string
  body: string
  attachmentMediaId: string | null
  createdAt: Date
  sender: { displayName: string | null }
}

function shape(m: MessageRow) {
  return {
    id: m.id,
    senderId: m.senderId,
    senderName: m.sender.displayName?.trim() || 'Member',
    kind: m.kind,
    body: m.body,
    attachmentMediaId: m.attachmentMediaId,
    createdAt: m.createdAt.toISOString(),
  }
}

const messageSelect = {
  id: true,
  senderId: true,
  kind: true,
  body: true,
  attachmentMediaId: true,
  createdAt: true,
  sender: { select: { displayName: true } },
} as const

/** Messages after `?since=<messageId|ISO>` (oldest first, one bounded page). Without `since`, the latest page. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: conversationId } = await params
  const userId = await resolveUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!(await isParticipant(conversationId, userId))) return notFound()

  const since = new URL(request.url).searchParams.get('since')?.trim()

  if (!since) {
    const latest = await prisma.message.findMany({
      where: { conversationId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PAGE_SIZE,
      select: messageSelect,
    })
    return NextResponse.json({ messages: latest.reverse().map(shape) })
  }

  let after: { createdAt: Date; id: string | null }
  if (ISO_LIKE.test(since)) {
    const date = new Date(since)
    if (Number.isNaN(date.getTime())) return NextResponse.json({ error: 'Invalid cursor.' }, { status: 400 })
    after = { createdAt: date, id: null }
  } else {
    const cursor = await prisma.message.findFirst({
      where: { id: since, conversationId },
      select: { createdAt: true, id: true },
    })
    if (!cursor) return NextResponse.json({ error: 'Invalid cursor.' }, { status: 400 })
    after = { createdAt: cursor.createdAt, id: cursor.id }
  }

  const messages = await prisma.message.findMany({
    where: {
      conversationId,
      ...(after.id
        ? { OR: [{ createdAt: { gt: after.createdAt } }, { createdAt: after.createdAt, id: { gt: after.id } }] }
        : { createdAt: { gt: after.createdAt } }),
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: PAGE_SIZE,
    select: messageSelect,
  })
  return NextResponse.json({ messages: messages.map(shape) })
}

/** Send a message into a conversation the caller participates in. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: conversationId } = await params
  const userId = await resolveUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Participant check FIRST -- before any body or media validation.
  if (!(await isParticipant(conversationId, userId))) return notFound()
  // Blocked 1:1 pair: same 404 as the participant check (no oracle).
  if (await isBlockedDirect(conversationId, userId)) return notFound()

  const ip = rateLimitIp(request.headers)
  const { success } = rateLimit({ key: `conv-msg:${userId}:${ip}`, limit: 60, windowMs: 60_000 })
  if (!success) return NextResponse.json({ error: 'Slow down a moment.' }, { status: 429 })

  const parsed = sendSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid message.' }, { status: 400 })
  const { kind, body = '', attachmentMediaId } = parsed.data

  if (kind === 'TEXT') {
    if (body.length === 0) return NextResponse.json({ error: 'A message body is required.' }, { status: 400 })
    if (attachmentMediaId) return NextResponse.json({ error: 'Text messages cannot have an attachment.' }, { status: 400 })
  } else {
    if (!attachmentMediaId) return NextResponse.json({ error: 'An attachment is required.' }, { status: 400 })
    try {
      const mediaKind = await assertChatMedia(prisma, conversationId, userId, attachmentMediaId)
      // VOICE is a chat-audio attachment (resolves to AUDIO); otherwise the kind must match the media.
      const expected = kind === 'VOICE' ? 'AUDIO' : kind
      if (mediaKind !== expected) return NextResponse.json({ error: 'Attachment not found.' }, { status: 404 })
    } catch (err) {
      if ((err as { status?: number })?.status === 404) {
        return NextResponse.json({ error: 'Attachment not found.' }, { status: 404 })
      }
      throw err
    }
  }

  const now = new Date()
  const [message] = await prisma.$transaction([
    prisma.message.create({
      data: {
        conversationId,
        senderId: userId,
        kind,
        body,
        attachmentMediaId: kind === 'TEXT' ? null : attachmentMediaId,
      },
      select: messageSelect,
    }),
    prisma.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: now } }),
    prisma.conversationParticipant.update({
      where: { conversationId_userId: { conversationId, userId } },
      data: { lastReadAt: now },
    }),
  ])

  // Slice 25b: tell the other person, coalesced per conversation. Never throws.
  await notifyDirectMessage(conversationId, userId)
  return NextResponse.json({ message: shape(message) }, { status: 201 })
}

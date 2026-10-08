/**
 * Slice 15b: get-or-create the 1:1 conversation between the caller and another
 * user. Uses the same Conversation/ConversationParticipant shape as
 * /api/friends/chat (no groupId, exactly two participants) so there is no
 * parallel scheme. Refused (404, no oracle) when either side has blocked the
 * other.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { DirectConversationError, getOrCreateDirectConversation } from '@/lib/chat/direct'

const bodySchema = z.object({ userId: z.string().min(1).max(200) })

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

const notFound = () => NextResponse.json({ error: 'User not found.' }, { status: 404 })

export async function POST(request: NextRequest) {
  const callerId = await resolveUserId()
  if (!callerId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'A user is required.' }, { status: 400 })
  const otherId = parsed.data.userId
  if (otherId === callerId) return NextResponse.json({ error: 'You cannot message yourself.' }, { status: 400 })

  const other = await prisma.user.findUnique({ where: { id: otherId }, select: { id: true } })
  if (!other) return notFound()
  try {
    const conversationId = await getOrCreateDirectConversation(callerId, otherId)
    return NextResponse.json({ conversationId })
  } catch (err) {
    // A blocked pair is the same 404 as an unknown user (no oracle).
    if (err instanceof DirectConversationError && err.status === 404) return notFound()
    throw err
  }
}

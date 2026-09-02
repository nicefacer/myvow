import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { openMessageContent, openMessageStructured } from '@/lib/ai-chat-crypto'

const patchSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  model: z.string().trim().max(64).optional(),
  mode: z.enum(['NORMAL', 'PREPARATION', 'BOUNDARY', 'DECISION']).optional(),
  pinned: z.boolean().optional(),
})

async function currentUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  return user?.id ?? null
}

/**
 * Ownership check. Every handler below scopes by userId as well as id, so one
 * user can never read or mutate another user's thread by guessing an id.
 */
async function ownedConversation(id: string, userId: string) {
  return prisma.aiConversation.findFirst({ where: { id, userId }, select: { id: true } })
}

/** One thread with its full message history. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const conversation = await prisma.aiConversation.findFirst({
    where: { id, userId },
    include: {
      messages: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          role: true,
          content: true,
          structured: true,
          encryptedContent: true,
          encryptedStructured: true,
          createdAt: true,
        },
      },
    },
  })

  if (!conversation) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Unseal on the way out. Rows written before the encryption backfill still
  // carry plaintext, so the helpers take whichever copy exists.
  const { messages, ...thread } = conversation
  return NextResponse.json({
    conversation: {
      ...thread,
      messages: messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: openMessageContent(m),
        structured: openMessageStructured(m),
        createdAt: m.createdAt,
      })),
    },
  })
}

/** Rename, pin, or switch the model/mode of a thread. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  if (!(await ownedConversation(id, userId))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const parsed = patchSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  }

  const conversation = await prisma.aiConversation.update({
    where: { id },
    data: parsed.data,
    select: { id: true, title: true, model: true, mode: true, pinned: true, updatedAt: true },
  })

  return NextResponse.json({ conversation })
}

/** Delete a thread and everything in it. */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  if (!(await ownedConversation(id, userId))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  // Messages cascade on the foreign key.
  await prisma.aiConversation.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}

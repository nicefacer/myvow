import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'

const createSchema = z.object({
  title: z.string().trim().max(160).optional(),
  model: z.string().trim().max(64).optional(),
  mode: z.enum(['NORMAL', 'PREPARATION', 'BOUNDARY', 'DECISION']).optional(),
})

/** The signed-in user's id, or null. */
async function currentUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } })
  return user?.id ?? null
}

/** Threads for the signed-in user, most recently active first. */
export async function GET() {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const conversations = await prisma.aiConversation.findMany({
    where: { userId },
    orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
    take: 100,
    select: {
      id: true,
      title: true,
      model: true,
      mode: true,
      pinned: true,
      updatedAt: true,
    },
  })

  return NextResponse.json({ conversations })
}

/** Start a new thread. */
export async function POST(request: NextRequest) {
  const userId = await currentUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { success } = rateLimit({ key: `ai-conv:${userId}`, limit: 30, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many new chats. Give it a moment.' }, { status: 429 })
  }

  const parsed = createSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  }

  const conversation = await prisma.aiConversation.create({
    data: {
      userId,
      title: parsed.data.title || 'New chat',
      ...(parsed.data.model ? { model: parsed.data.model } : {}),
      ...(parsed.data.mode ? { mode: parsed.data.mode } : {}),
    },
    select: { id: true, title: true, model: true, mode: true, pinned: true, updatedAt: true },
  })

  return NextResponse.json({ conversation }, { status: 201 })
}

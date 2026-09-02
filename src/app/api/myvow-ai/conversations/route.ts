import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import type { Role } from '@prisma/client'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { canUseContextClass, defaultContextClassFor } from '@/lib/ai-chat-crypto'

const createSchema = z.object({
  title: z.string().trim().max(160).optional(),
  model: z.string().trim().max(64).optional(),
  mode: z.enum(['NORMAL', 'PREPARATION', 'BOUNDARY', 'DECISION']).optional(),
  // Everyone shares one assistant, so a thread has to say what it is. Omitted
  // means "whatever my role implies"; a coach or staff member can ask for
  // PERSONAL_SUPPORT when the conversation really is about their own marriage.
  contextClass: z
    .enum(['PERSONAL_SUPPORT', 'PROVIDER_WORKBENCH', 'BUSINESS_OPERATIONS'])
    .optional(),
})

/** The signed-in user's id and role, or null. */
async function currentUser(): Promise<{ id: string; role: Role } | null> {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  return prisma.user.findUnique({ where: { email }, select: { id: true, role: true } })
}

/** The signed-in user's id, or null. */
async function currentUserId(): Promise<string | null> {
  return (await currentUser())?.id ?? null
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
      contextClass: true,
      updatedAt: true,
    },
  })

  return NextResponse.json({ conversations })
}

/** Start a new thread. */
export async function POST(request: NextRequest) {
  const user = await currentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { success } = rateLimit({ key: `ai-conv:${user.id}`, limit: 30, windowMs: 60_000 })
  if (!success) {
    return NextResponse.json({ error: 'Too many new chats. Give it a moment.' }, { status: 429 })
  }

  const parsed = createSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  }

  // The role comes from the database, never from the request, so a caller
  // cannot claim a capacity they do not hold. An explicit class is honoured
  // only if their role actually permits it.
  const contextClass = parsed.data.contextClass ?? defaultContextClassFor(user.role)
  if (!canUseContextClass(user.role, contextClass)) {
    return NextResponse.json(
      { error: 'Your account cannot open that kind of conversation.' },
      { status: 403 }
    )
  }

  const conversation = await prisma.aiConversation.create({
    data: {
      userId: user.id,
      title: parsed.data.title || 'New chat',
      contextClass,
      principalRoleAtCreation: user.role,
      ...(parsed.data.model ? { model: parsed.data.model } : {}),
      ...(parsed.data.mode ? { mode: parsed.data.mode } : {}),
    },
    select: {
      id: true,
      title: true,
      model: true,
      mode: true,
      pinned: true,
      contextClass: true,
      updatedAt: true,
    },
  })

  return NextResponse.json({ conversation }, { status: 201 })
}

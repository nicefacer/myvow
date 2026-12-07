import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import type { Role } from '@prisma/client'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import { rateLimit } from '@/lib/rate-limit'
import { canUseContextClass, defaultContextClassFor } from '@/lib/ai-chat-crypto'
import { CLOSED_STATUSES, refuseIfCounselingClosed } from '@/lib/closed-conversation'

const createSchema = z.object({
  title: z.string().trim().max(160).optional(),
  model: z.string().trim().max(64).optional(),
  // Accepts the three Scripture Intelligence Engine modes and the four
  // legacy values a cached client bundle may still send. Legacy values are
  // never emitted by this app and resolveMode() maps them to INTEGRATED;
  // they are accepted here so an open tab cannot start failing on deploy.
  mode: z
    .enum([
      'CLINICAL',
      'BIBLICAL',
      'INTEGRATED',
      'NORMAL',
      'PREPARATION',
      'BOUNDARY',
      'DECISION',
    ])
    .optional(),
  // Everyone shares one assistant, so a thread has to say what it is. Omitted
  // means "whatever my role implies"; a coach or staff member can ask for
  // PERSONAL_SUPPORT when the conversation really is about their own marriage.
  contextClass: z
    .enum(['PERSONAL_SUPPORT', 'PROVIDER_WORKBENCH', 'BUSINESS_OPERATIONS'])
    .optional(),
})

/** The signed-in user's id, subject and role, or null. */
async function currentUser(): Promise<{ id: string; subjectId: string | null; role: Role } | null> {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  return prisma.user.findUnique({
    where: { email },
    select: { id: true, subjectId: true, role: true },
  })
}

/**
 * Threads for the signed-in user, most recently active first.
 *
 * While the member's counseling is closed this lists nothing -- no titles,
 * no ids, no timestamps. Titles are generated from the member's first
 * message, and even updatedAt says when she last talked. The 423 carries the
 * code the Workspace turns into the crisis screen, and that screen is how the
 * UI says conversations exist and are paused, without naming any of them.
 */
export async function GET() {
  const user = await currentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const refusal = await refuseIfCounselingClosed(user, 'GET /api/chatrestore/conversations')
  if (refusal) return NextResponse.json(refusal.body, { status: refusal.status })

  // Postgres RLS (defense-in-depth, Slice 7): runs on the restricted app role
  // with app.user_id/app.role set for this transaction, so the `userId`
  // filter below is backstopped at the DB layer too.
  const conversations = await withRls(user.id, user.role, (tx) =>
    tx.aiConversation.findMany({
      // The status filter as well: a thread closed after the gate above ran
      // must still not be listed.
      where: { userId: user.id, status: { notIn: CLOSED_STATUSES } },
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
  )

  return NextResponse.json({ conversations })
}

/**
 * Start a new thread.
 *
 * Refused while counseling is closed, for the reason the chat route refuses
 * a turn on a fresh thread: a new thread is continuing to type, and the
 * member would come back from her code to an empty thread someone else
 * opened in her account.
 */
export async function POST(request: NextRequest) {
  const user = await currentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const refusal = await refuseIfCounselingClosed(user, 'POST /api/chatrestore/conversations')
  if (refusal) return NextResponse.json(refusal.body, { status: refusal.status })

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

  const conversation = await withRls(user.id, user.role, (tx) =>
    tx.aiConversation.create({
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
  )

  return NextResponse.json({ conversation }, { status: 201 })
}

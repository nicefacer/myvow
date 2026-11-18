import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { withRls } from '@/lib/rls'
import type { Role } from '@prisma/client'
import { openMessageContent, openMessageStructured } from '@/lib/ai-chat-crypto'
import { CLOSED_STATUSES, refuseIfCounselingClosed } from '@/lib/closed-conversation'

const patchSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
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
  pinned: z.boolean().optional(),
})

async function currentUser(): Promise<{ id: string; subjectId: string | null; role: Role } | null> {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  return prisma.user.findUnique({ where: { email }, select: { id: true, subjectId: true, role: true } })
}

/**
 * The closed-counseling gate, shared by every handler below.
 *
 * Runs after the session check and BEFORE the ownership lookup. While the
 * caller's counseling is closed every id gets the same 423 -- her own thread,
 * a missing one, another member's -- so a phone-holder cannot use this route
 * to learn which ids exist. A caller whose counseling is open falls through
 * to the ownership check, where another member's thread (closed or not) is a
 * 404 indistinguishable from one that does not exist.
 *
 * PATCH and DELETE are gated as well as GET. PATCH answers with the stored
 * title, so pinning a thread would read it back; DELETE would let whoever
 * holds the phone destroy the history the panic control exists to keep.
 */
async function closedRefusal(user: { id: string; subjectId: string | null }, method: string) {
  const refusal = await refuseIfCounselingClosed(
    user,
    `${method} /api/chatrestore/conversations/[id]`
  )
  return refusal ? NextResponse.json(refusal.body, { status: refusal.status }) : null
}

/**
 * Ownership check. Every handler below scopes by userId as well as id, so one
 * user can never read or mutate another user's thread by guessing an id.
 */
async function ownedConversation(id: string, userId: string, role: Role) {
  return withRls(userId, role, (tx) =>
    tx.aiConversation.findFirst({ where: { id, userId }, select: { id: true } })
  )
}

/** One thread with its full message history. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const refused = await closedRefusal(user, 'GET')
  if (refused) return refused
  const userId = user.id

  const { id } = await params
  // The status filter as well as the gate above: a lock or a panic can land
  // between the two queries, and the history must not ride out on that gap.
  const conversation = await withRls(userId, user.role, (tx) =>
    tx.aiConversation.findFirst({
      where: { id, userId, status: { notIn: CLOSED_STATUSES } },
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
  )

  if (!conversation) {
    // Re-asked so a thread closed in that gap still gets the one closed
    // answer rather than a 404 that would contradict it.
    return (await closedRefusal(user, 'GET')) ?? NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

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
  const user = await currentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const refused = await closedRefusal(user, 'PATCH')
  if (refused) return refused
  const userId = user.id

  const { id } = await params
  if (!(await ownedConversation(id, userId, user.role))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const parsed = patchSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  }

  const conversation = await withRls(userId, user.role, (tx) =>
    tx.aiConversation.update({
      where: { id },
      data: parsed.data,
      select: { id: true, title: true, model: true, mode: true, pinned: true, updatedAt: true },
    })
  )

  return NextResponse.json({ conversation })
}

/** Delete a thread and everything in it. */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await currentUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const refused = await closedRefusal(user, 'DELETE')
  if (refused) return refused
  const userId = user.id

  const { id } = await params
  if (!(await ownedConversation(id, userId, user.role))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  // Messages cascade on the foreign key.
  await withRls(userId, user.role, (tx) => tx.aiConversation.delete({ where: { id } }))
  return NextResponse.json({ ok: true })
}

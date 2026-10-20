/**
 * /api/counseling/claims/[claimId]/messages -- the claim thread (plan task B3).
 *
 *   GET   the thread, oldest first, for either party or an administrator.
 *   POST  { body } adds a message, as whichever party is asking.
 *
 * The author's role is derived from the session, never taken from the body, so
 * nobody can post as the other side. The library refuses a stranger with the
 * same answer it gives for a claim that does not exist.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { DisputeThreadRefused, postMessage, readThread } from '@/lib/disputes/messages'
import { tellOtherPartyOfMessage } from '@/lib/disputes/notices'

const bodySchema = z.object({ body: z.string().min(1).max(4000) })

async function caller(): Promise<{ id: string } | null> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) return null
  return prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } })
}

function refused(error: unknown): NextResponse | null {
  if (error instanceof DisputeThreadRefused) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
  }
  return null
}

export async function GET(_req: Request, { params }: { params: Promise<{ claimId: string }> }) {
  const { claimId } = await params
  const user = await caller()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json(await readThread({ claimId, readerUserId: user.id }))
  } catch (error) {
    const answer = refused(error)
    if (answer) return answer
    console.error('[disputes] a claim thread could not be read', error)
    return NextResponse.json({ error: 'Could not open the thread.' }, { status: 500 })
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ claimId: string }> }) {
  const { claimId } = await params
  const user = await caller()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Write a message first.' }, { status: 400 })

  try {
    const { messageId, authorRole } = await postMessage({
      claimId,
      authorUserId: user.id,
      body: parsed.data.body,
    })
    // Tell the other side there is something to read. Their deadline has not
    // moved, and the notice says so: a reply is not an extension.
    await notifyOtherParty(claimId, user.id, authorRole)
    return NextResponse.json({ ok: true, messageId, authorRole }, { status: 201 })
  } catch (error) {
    const answer = refused(error)
    if (answer) return answer
    console.error('[disputes] a claim message could not be written', error)
    return NextResponse.json({ error: 'Could not send that message.' }, { status: 500 })
  }
}

/**
 * The recipient is the other party, worked out from the claim rather than from
 * the request: the buyer through the escrow's subject, the seller through the
 * counselor's own account. An administrator posting tells both.
 */
async function notifyOtherParty(
  claimId: string,
  authorUserId: string,
  authorRole: 'BUYER' | 'SELLER' | 'ADMIN'
): Promise<void> {
  const claim = await prisma.disputeClaim.findUnique({
    where: { id: claimId },
    select: { escrow: { select: { subjectId: true, counselorId: true } } },
  })
  if (!claim) return
  const [buyer, counselor] = await Promise.all([
    prisma.user.findFirst({ where: { subjectId: claim.escrow.subjectId }, select: { id: true } }),
    prisma.counselor.findUnique({ where: { id: claim.escrow.counselorId }, select: { userId: true } }),
  ])
  const recipients =
    authorRole === 'BUYER'
      ? [counselor?.userId]
      : authorRole === 'SELLER'
        ? [buyer?.id]
        : [buyer?.id, counselor?.userId]
  for (const recipientUserId of recipients) {
    if (recipientUserId && recipientUserId !== authorUserId) {
      await tellOtherPartyOfMessage({ recipientUserId, fromRole: authorRole })
    }
  }
}

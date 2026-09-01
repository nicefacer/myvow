import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'

const bodySchema = z.object({ reply: z.string().min(20).max(4000) })

/**
 * The counselor's answer to a claim.
 *
 * Their income is at stake, so they get to respond before anything is
 * summarised or decided. If the reply window elapses without one, triage
 * proceeds and records the absence rather than stalling indefinitely.
 */
export async function POST(req: Request, { params }: { params: Promise<{ claimId: string }> }) {
  const { claimId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please describe what happened, in at least a couple of sentences.' },
      { status: 400 }
    )
  }

  const claim = await prisma.disputeClaim.findUnique({
    where: { id: claimId },
    select: {
      id: true,
      status: true,
      escrow: { select: { counselor: { select: { userId: true } } } },
    },
  })
  if (!claim) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  })
  if (!user?.id || user.id !== claim.escrow.counselor.userId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  if (claim.status !== 'AWAITING_COUNSELOR') {
    return NextResponse.json({ error: 'This claim is no longer open for reply.' }, { status: 409 })
  }

  await prisma.disputeClaim.update({
    where: { id: claimId },
    data: {
      encryptedCounselorReply: encryptToBytes(parsed.data.reply),
      keyVersion: PHI_KEY_VERSION,
      counselorRepliedAt: new Date(),
      status: 'AWAITING_REVIEW',
    },
  })

  return NextResponse.json({ ok: true })
}

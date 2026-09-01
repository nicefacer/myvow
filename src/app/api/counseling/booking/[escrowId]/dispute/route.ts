import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { assertClaimBounds, canFileClaim, COUNSELOR_REPLY_HOURS } from '@/lib/escrow/claims'
import { transitionEscrow } from '@/lib/escrow/ledger'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'
import type { EscrowStatusName } from '@/lib/escrow/state'

const bodySchema = z.object({
  claimType: z.enum(['SCOPE_FAILURE', 'QUALITY_SHORTFALL', 'MISREPRESENTATION']),
  requestedRefundBps: z.number().int(),
  statement: z.string().min(20).max(4000),
})

export async function POST(req: Request, { params }: { params: Promise<{ escrowId: string }> }) {
  const { escrowId } = await params
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Tell us how much you are asking for and why, in at least a couple of sentences.' },
      { status: 400 }
    )
  }

  const escrow = await prisma.escrowTransaction.findUnique({
    where: { id: escrowId },
    select: { id: true, status: true, subjectId: true, autoReleaseAt: true },
  })
  if (!escrow) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { subjectId: true },
  })
  if (!user?.subjectId || user.subjectId !== escrow.subjectId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  if (
    !canFileClaim(
      { status: escrow.status as EscrowStatusName, autoReleaseAt: escrow.autoReleaseAt },
      new Date()
    )
  ) {
    return NextResponse.json(
      { error: 'This booking is outside the window for raising a concern.' },
      { status: 409 }
    )
  }

  try {
    assertClaimBounds(parsed.data.claimType, parsed.data.requestedRefundBps)
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid amount' },
      { status: 400 }
    )
  }

  await prisma.disputeClaim.create({
    data: {
      escrowId,
      claimType: parsed.data.claimType,
      requestedRefundBps: parsed.data.requestedRefundBps,
      encryptedClientStatement: encryptToBytes(parsed.data.statement),
      keyVersion: PHI_KEY_VERSION,
      counselorReplyDueAt: new Date(Date.now() + COUNSELOR_REPLY_HOURS * 3600_000),
    },
  })

  // Clearing autoReleaseAt freezes the window. Without this a claim filed at
  // hour 71 would be overtaken and the money gone before anyone read it.
  await transitionEscrow({
    escrowId,
    to: 'DISPUTED',
    action: 'CLIENT_DISPUTE',
    actorClass: 'CLIENT',
    data: { autoReleaseAt: null },
  })

  return NextResponse.json({ ok: true }, { status: 201 })
}

import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { adjustWallet } from '@/lib/wallet/wallet'

const bodySchema = z.object({
  counselorId: z.string().uuid(),
  disputeClaimId: z.string().uuid().optional(),
  hours: z.number().min(0.5).max(4).default(1),
  reason: z.string().min(20).max(300),
})

/**
 * Pays a counselor for time lost to a platform failure -- the
 * MISREPRESENTATION case, where MyVow garbled the client's brief.
 *
 * Platform-funded and structurally separate from escrow: paying a counselor
 * out of another client's held money would be exactly the custody problem the
 * escrow design avoids. Admin-only and always attributed to a named approver,
 * because it is a discretionary payment out of company funds.
 */
export async function POST(req: Request) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true },
  })
  if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'A goodwill payment needs a reason.' }, { status: 400 })
  }

  const counselor = await prisma.counselor.findUnique({
    where: { id: parsed.data.counselorId },
    select: { id: true, hourlyRateCents: true, userId: true },
  })
  if (!counselor) return NextResponse.json({ error: 'Unknown counselor' }, { status: 404 })
  if (!counselor.userId) {
    return NextResponse.json({ error: 'Counselor has no MyVow account to credit' }, { status: 409 })
  }

  const amountCents = Math.round(counselor.hourlyRateCents * parsed.data.hours)

  try {
    // Into the counselor's wallet, never straight to a bank (owner decision
    // 2026-10-14). Still platform funds, not any client's held money: an
    // admin credit with the reason, attributed to the approving admin.
    const { entryId } = await adjustWallet({
      adminUserId: user.id,
      userId: counselor.userId,
      direction: 'CREDIT',
      amountCents,
      note: `Goodwill payment: ${parsed.data.reason}`,
    })
    const transferRef = `wallet:${entryId}`

    const payment = await prisma.platformGoodwillPayment.create({
      data: {
        counselorId: counselor.id,
        amountCents,
        currency: 'USD',
        reason: parsed.data.reason,
        disputeClaimId: parsed.data.disputeClaimId ?? null,
        approvedByUserId: user.id,
        gatewayTransferRef: transferRef,
      },
    })
    return NextResponse.json(payment, { status: 201 })
  } catch (err) {
    console.error('[goodwill] payment failed', err)
    return NextResponse.json({ error: 'Could not send this payment.' }, { status: 500 })
  }
}

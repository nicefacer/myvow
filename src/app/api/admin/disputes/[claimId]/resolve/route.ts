import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { EscrowChargedBackError, refundEscrow, releaseEscrow } from '@/lib/escrow/ledger'
import { RefundOutsideBandError, assertSettlementBps } from '@/lib/money/refund-band'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'
import { encryptToBytes, PHI_KEY_VERSION } from '@/lib/encryption'

const bodySchema = z.object({
  resolutionRefundBps: z.number().int().min(0).max(10000),
  note: z.string().min(10).max(2000),
  offerRematch: z.boolean().optional(),
})

/**
 * A named human finalises the refund.
 *
 * There is no code path anywhere that moves money on the AI's say-so; the
 * triage brief is an aid to the person reading this, and carries no figure.
 */
export async function POST(req: Request, { params }: { params: Promise<{ claimId: string }> }) {
  const { claimId } = await params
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
    return NextResponse.json({ error: 'A decision needs an amount and a reason.' }, { status: 400 })
  }

  const claim = await prisma.disputeClaim.findUnique({
    where: { id: claimId },
    select: { id: true, escrowId: true, status: true, claimType: true },
  })
  if (!claim) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (claim.status === 'RESOLVED') {
    return NextResponse.json({ error: 'Already resolved' }, { status: 409 })
  }

  // The band binds the administrator too (amendment M1). A figure between
  // nothing and the floor, or between the ceiling and everything, is refused
  // rather than clamped: the policy the two parties were held to is the policy
  // the escalation applies, and a figure nobody can point at in the policy is
  // exactly what makes a decision look arbitrary to whichever side loses by
  // it. Nothing and everything stay available, because the policy names both:
  // a job completed as agreed and a job whose instructions were ignored.
  try {
    assertSettlementBps(parsed.data.resolutionRefundBps)
  } catch (err) {
    if (err instanceof RefundOutsideBandError) {
      return NextResponse.json({ error: err.message }, { status: 422 })
    }
    throw err
  }

  try {
    if (parsed.data.resolutionRefundBps === 0) {
      await releaseEscrow({
        escrowId: claim.escrowId,
        action: 'DISPUTE_RESOLVED_NO_REFUND',
        actorClass: 'ADMIN',
        gateway: stripeGateway,
      })
    } else {
      await refundEscrow({
        escrowId: claim.escrowId,
        refundBps: parsed.data.resolutionRefundBps,
        action:
          parsed.data.resolutionRefundBps >= 10000
            ? 'DISPUTE_RESOLVED_FULL'
            : 'DISPUTE_RESOLVED_PARTIAL',
        actorClass: 'ADMIN',
        gateway: stripeGateway,
      })
    }

    await prisma.disputeClaim.update({
      where: { id: claimId },
      data: {
        status: 'RESOLVED',
        resolvedByUserId: user.id,
        resolutionRefundBps: parsed.data.resolutionRefundBps,
        encryptedResolutionNote: encryptToBytes(parsed.data.note),
        keyVersion: PHI_KEY_VERSION,
        resolvedAt: new Date(),
        // A counselor who took work they could not deliver leaves the client
        // needing someone else, so a full scope-failure refund offers rematch
        // by default.
        rematchOffered:
          parsed.data.offerRematch ??
          (claim.claimType === 'SCOPE_FAILURE' && parsed.data.resolutionRefundBps >= 10000),
      },
    })

    return NextResponse.json({ ok: true })
  } catch (err) {
    // A card dispute already emptied this escrow, so neither mover will touch
    // it. That is a refusal with a reason and not a failure: say which, so the
    // admin takes it to Stripe instead of retrying here. The claim is left
    // open deliberately -- there is no money to decide yet, and the network's
    // outcome either returns the escrow to the release path or closes it.
    if (err instanceof EscrowChargedBackError) {
      console.warn('[dispute] resolution refused: the escrow is frozen by a card dispute', {
        claimId,
        escrowId: claim.escrowId,
        disputeId: err.disputeId,
      })
      return NextResponse.json({ error: err.message }, { status: 409 })
    }
    console.error('[dispute] resolution failed', err)
    return NextResponse.json({ error: 'Could not apply this decision.' }, { status: 500 })
  }
}

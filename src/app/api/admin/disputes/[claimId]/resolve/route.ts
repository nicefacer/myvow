/**
 * POST /api/admin/disputes/[claimId]/resolve -- a named human finalises a
 * claim that the two parties could not settle.
 *
 * The rules moved into src/lib/disputes/settle.ts when the pipeline grew to
 * cover every surface (plan task B4). What that bought, besides one copy of
 * them: the band binds this desk exactly as it binds a counter-offer, the
 * decision cannot reach into a claim the parties are still working, and the
 * money is QUEUED for the Friday run rather than pushed out here -- so the
 * weekly cycle the refund policy publishes is the real one, and refunds still
 * settle before anybody is paid.
 *
 * There is no code path anywhere that moves money on the AI's say-so; the
 * triage brief is an aid to the person reading this, and carries no figure.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { authOptions } from '@/lib/auth'
import { EscrowChargedBackError } from '@/lib/escrow/ledger'
import { RefundOutsideBandError } from '@/lib/money/refund-band'
import { DisputeActionRefused, resolveClaimAsAdmin } from '@/lib/disputes/settle'

const bodySchema = z.object({
  resolutionRefundBps: z.number().int().min(0).max(10000),
  note: z.string().min(10).max(2000),
  offerRematch: z.boolean().optional(),
})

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

  try {
    const result = await resolveClaimAsAdmin({
      claimId,
      adminUserId: user.id,
      refundBps: parsed.data.resolutionRefundBps,
      note: parsed.data.note,
      offerRematch: parsed.data.offerRematch,
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    // A figure outside the policy is refused rather than clamped: settling a
    // party at a number they never agreed to is worse than asking again.
    if (err instanceof RefundOutsideBandError) {
      return NextResponse.json({ error: err.message }, { status: 422 })
    }
    // A card dispute already emptied this purchase, so nothing here can move
    // its money. A refusal with a reason, not a failure: the outcome follows
    // the card network, and the claim stays open until it does.
    if (err instanceof EscrowChargedBackError) {
      return NextResponse.json({ error: err.message }, { status: 409 })
    }
    if (err instanceof DisputeActionRefused) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    console.error('[dispute] resolution failed', err)
    return NextResponse.json({ error: 'Could not apply this decision.' }, { status: 500 })
  }
}

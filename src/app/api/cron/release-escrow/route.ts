import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { shouldAutoRelease, type EscrowStatusName } from '@/lib/escrow/state'
import { releaseEscrow } from '@/lib/escrow/ledger'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'

/**
 * Releases escrows whose client window has elapsed.
 *
 * Fails safe: if this never runs, nothing auto-releases and funds stay held.
 * That is the right direction to fail, but silent non-release is the quiet
 * failure of this subsystem -- a counselor waiting on money nobody noticed --
 * so the response reports counts for monitoring.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const now = new Date()
  const candidates = await prisma.escrowTransaction.findMany({
    where: { status: 'HELD', autoReleaseAt: { lte: now }, counselorCompletedAt: { not: null } },
    select: {
      id: true,
      status: true,
      counselorCompletedAt: true,
      clientCompletedAt: true,
      autoReleaseAt: true,
    },
    take: 200,
  })

  let released = 0
  let failed = 0
  for (const candidate of candidates) {
    if (!shouldAutoRelease({ ...candidate, status: candidate.status as EscrowStatusName }, now)) {
      continue
    }
    try {
      await releaseEscrow({
        escrowId: candidate.id,
        action: 'AUTO_RELEASE',
        actorClass: 'SYSTEM',
        gateway: stripeGateway,
      })
      released++
    } catch (err) {
      // Leave it HELD and retry next run rather than marking a release that
      // did not happen.
      console.error('[cron] release failed', candidate.id, err)
      failed++
    }
  }

  return NextResponse.json({ considered: candidates.length, released, failed })
}

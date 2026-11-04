import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { shouldAutoRelease, type EscrowStatusName } from '@/lib/escrow/state'
import { releaseEscrow, ProcessorFeeNotRecordedError } from '@/lib/escrow/ledger'
import { stripeGateway } from '@/lib/escrow/stripe-gateway'
import { isCronAuthorized } from '@/lib/course-builder/http'

/**
 * Releases escrows whose client window has elapsed, and retries releases
 * that both parties confirmed but that could not be paid at the time.
 *
 * Fails safe: if this never runs, nothing auto-releases and funds stay held.
 * That is the right direction to fail, but silent non-release is the quiet
 * failure of this subsystem -- a counselor waiting on money nobody noticed --
 * so the response reports counts for monitoring.
 */
export async function POST(req: Request) {
  // Constant-time, via the shared helper. A plain `!==` on a bearer secret
  // compares byte by byte and returns early, which leaks the secret's prefix
  // through response timing; the other cron routes already compare this way.
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const now = new Date()
  const candidates = await prisma.escrowTransaction.findMany({
    // Both release paths, not only the elapsed window: a release attempted
    // when both parties confirmed can be refused (most often because the
    // processor fee is not recorded yet), and it must be retried hourly
    // rather than waiting for the 72-hour window to pass.
    where: {
      status: 'HELD',
      counselorCompletedAt: { not: null },
      OR: [{ autoReleaseAt: { lte: now } }, { clientCompletedAt: { not: null } }],
    },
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
  // Reported separately from failures: waiting for the processor's fee is
  // expected for a short while after a charge, and alarming only if it
  // persists.
  let awaitingProcessorFee = 0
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
      if (err instanceof ProcessorFeeNotRecordedError) {
        console.warn('[cron] release waiting for processor fee', candidate.id)
        awaitingProcessorFee++
        continue
      }
      console.error('[cron] release failed', candidate.id, err)
      failed++
    }
  }

  return NextResponse.json({
    considered: candidates.length,
    released,
    failed,
    awaitingProcessorFee,
  })
}

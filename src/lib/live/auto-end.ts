/**
 * Server-side safety net for abandoned live sessions.
 *
 * A host (testimonial) or leader (prayer circle) who closes their tab leaves a
 * session LIVE forever -- watchers' tokens keep working and, for a prayer
 * recording, the egress never gets a clean end. This sweep ends any LIVE
 * session whose startedAt is older than the maximum allowed duration, best-
 * effort stopping its egress first. Runs from the media-cleanup cron.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { isEgressConfigured, egressClient } from '@/lib/livekit/egress'

const DEFAULT_MAX_HOURS = 6

function maxHours(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number.parseInt(env.LIVE_SESSION_MAX_HOURS ?? '', 10)
  return Number.isInteger(raw) && raw > 0 ? raw : DEFAULT_MAX_HOURS
}

/**
 * End LIVE testimonial + prayer sessions started longer ago than the max
 * duration. Egress for stale recording sessions is stopped best-effort first
 * (the egress_ended webhook then finalizes the recording as usual). Returns
 * how many of each were ended.
 */
export async function endAbandonedLiveSessions(
  now: number = Date.now()
): Promise<{ testimonial: number; prayer: number }> {
  const cutoff = new Date(now - maxHours() * 60 * 60 * 1000)
  const endedAt = new Date(now)

  // Stop egress for stale recording sessions before flipping them to ENDED, so
  // a lingering recording is cut off promptly. Purely best-effort.
  if (isEgressConfigured()) {
    const [t, p] = await Promise.all([
      prisma.testimonialLiveSession.findMany({
        where: { status: 'LIVE', startedAt: { lt: cutoff }, egressId: { not: null } },
        select: { egressId: true },
      }),
      prisma.prayerCircleSession.findMany({
        where: { status: 'LIVE', startedAt: { lt: cutoff }, egressId: { not: null } },
        select: { egressId: true },
      }),
    ])
    const client = egressClient()
    await Promise.all(
      [...t, ...p].map((s) => (s.egressId ? client.stopEgress(s.egressId).catch(() => undefined) : undefined))
    )
  }

  const [testimonial, prayer] = await Promise.all([
    prisma.testimonialLiveSession.updateMany({
      where: { status: 'LIVE', startedAt: { lt: cutoff } },
      data: { status: 'ENDED', endedAt },
    }),
    prisma.prayerCircleSession.updateMany({
      where: { status: 'LIVE', startedAt: { lt: cutoff } },
      data: { status: 'ENDED', endedAt },
    }),
  ])
  return { testimonial: testimonial.count, prayer: prayer.count }
}

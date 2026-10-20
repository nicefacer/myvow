/**
 * Gathers the Slice 24 ranking signals (src/lib/coach-ranking.ts) for a set
 * of published coaches in a handful of batched queries, and scores them.
 *
 * Counts only, never viewers: storefront events carry no identity by design,
 * presence is one timestamp per user, and completed work is counted per
 * counselor without naming a client.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import { coachResponseMinutes } from '@/lib/presence/response-time'
import { rankScore, type RankingResult, type RankingSignals } from '@/lib/coach-ranking'

const DAY = 86_400_000

export type RankableProfile = {
  id: string
  userId: string
  counselorId: string | null
  ratingAverage: number | null
  ratingCount: number | null
  acceptingClients: boolean
}

/** Each profile's signals, keyed by profile id. */
export async function rankingSignals(profiles: RankableProfile[], now: Date = new Date()): Promise<Map<string, RankingSignals>> {
  const out = new Map<string, RankingSignals>()
  if (profiles.length === 0) return out
  const profileIds = profiles.map((p) => p.id)
  const userIds = profiles.map((p) => p.userId)
  const counselorIds = profiles.map((p) => p.counselorId).filter((id): id is string => Boolean(id))
  const since30 = new Date(now.getTime() - 30 * DAY)
  const since180 = new Date(now.getTime() - 180 * DAY)

  const [presence, events, orders, sessions, refundedOrders, refundedSessions, responses] = await Promise.all([
    prisma.userPresence.findMany({ where: { userId: { in: userIds } }, select: { userId: true, lastSeenAt: true } }),
    prisma.coachStorefrontEvent.groupBy({
      by: ['profileId', 'kind'],
      where: { profileId: { in: profileIds }, kind: { in: ['SEARCH_IMPRESSION', 'SEARCH_CLICK'] }, createdAt: { gte: since30 } },
      _count: { _all: true },
    }),
    counselorIds.length
      ? prisma.coachProductOrder.groupBy({
          by: ['counselorId'],
          where: { counselorId: { in: counselorIds }, status: 'ACCEPTED', acceptedAt: { gte: since180 } },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    counselorIds.length
      ? prisma.escrowTransaction.groupBy({
          by: ['counselorId'],
          where: { counselorId: { in: counselorIds }, status: 'RELEASED', releasedAt: { gte: since180 } },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    // Refunds over the same window as the finished work, counted as JOBS.
    // Both halves of a refund show up here: an order refunded whole (status
    // REFUNDED) and one settled part-way (refundedBps above zero), because a
    // coach who settles fairly with an unhappy client has still had a job come
    // back, and a coach who refuses everything should not look better for it.
    counselorIds.length
      ? prisma.coachProductOrder.groupBy({
          by: ['counselorId'],
          where: {
            counselorId: { in: counselorIds },
            paidAt: { gte: since180 },
            OR: [{ status: 'REFUNDED' }, { refundedBps: { gt: 0 } }],
          },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    counselorIds.length
      ? prisma.escrowTransaction.groupBy({
          by: ['counselorId'],
          where: {
            counselorId: { in: counselorIds },
            status: { in: ['REFUNDED', 'PARTIALLY_REFUNDED'] },
            refundedAt: { gte: since180 },
          },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    Promise.all(profiles.map((p) => coachResponseMinutes(p.userId).catch(() => null))),
  ])

  const seen = new Map(presence.map((r) => [r.userId, r.lastSeenAt]))
  const count = (profileId: string, kind: string) =>
    events.find((e) => e.profileId === profileId && e.kind === kind)?._count._all ?? 0
  const done = new Map<string, number>()
  for (const row of [...orders, ...sessions]) {
    done.set(row.counselorId, (done.get(row.counselorId) ?? 0) + row._count._all)
  }
  const back = new Map<string, number>()
  for (const row of [...refundedOrders, ...refundedSessions]) {
    back.set(row.counselorId, (back.get(row.counselorId) ?? 0) + row._count._all)
  }

  profiles.forEach((p, i) => {
    out.set(p.id, {
      ratingAverage: p.ratingAverage ?? 0,
      ratingCount: p.ratingCount ?? 0,
      responseMinutes: responses[i],
      lastSeenAt: seen.get(p.userId) ?? null,
      impressions: count(p.id, 'SEARCH_IMPRESSION'),
      clicks: count(p.id, 'SEARCH_CLICK'),
      completed: p.counselorId ? done.get(p.counselorId) ?? 0 : 0,
      refunded: p.counselorId ? back.get(p.counselorId) ?? 0 : 0,
      acceptingClients: p.acceptingClients,
    })
  })
  return out
}

/** Each profile's score, keyed by profile id. */
export async function rankProfiles(profiles: RankableProfile[], now: Date = new Date()): Promise<Map<string, RankingResult>> {
  const signals = await rankingSignals(profiles, now)
  const out = new Map<string, RankingResult>()
  for (const [id, s] of signals) out.set(id, rankScore(s, now))
  return out
}

/**
 * One coach's own ranking, for My Bookings: her score, its parts, and her
 * position among published coaches (1 = top before paid boosts). Null when
 * her storefront is not published -- unpublished coaches are not ranked.
 */
export async function coachOwnRanking(profileId: string, now: Date = new Date()) {
  const published = await prisma.coachProfile.findMany({
    where: { isPublished: true },
    select: { id: true, userId: true, counselorId: true, ratingAverage: true, ratingCount: true, acceptingClients: true },
  })
  if (!published.some((p) => p.id === profileId)) return null
  const scores = await rankProfiles(published, now)
  const mine = scores.get(profileId)
  if (!mine) return null
  const position = 1 + [...scores.values()].filter((r) => r.score > mine.score).length
  return { ...mine, position, of: published.length }
}

/**
 * The numbers behind My Bookings sections 2-5 (spec 6), read from
 * CoachStorefrontEvent and CoachProductOrder for ONE coach.
 *
 * Honest zeros: with no rows every figure is 0 (or null where a mean or a rank
 * has nothing to stand on), never a sample. The same queries carry real values
 * as rows arrive, so a coach's history starts at the true zero.
 *
 * Rank compares a coach's directory clicks with every other published coach's,
 * but only ever returns HER position and the size of the field -- never
 * another coach's name or numbers. With no clicks she is unranked ("not
 * enough data to rank yet") rather than tied for some position.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

export const ANALYTICS_WINDOW_DAYS = 30
const DAY_MS = 86_400_000

// ---------------------------------------------------------------------------
// Section 2: searches
// ---------------------------------------------------------------------------

export const SEARCH_PERIODS = ['hour', 'day', 'month', 'year'] as const
export type SearchPeriod = (typeof SEARCH_PERIODS)[number]

/** How many buckets each period shows: a day of hours, a month of days, ... */
const BUCKETS: Record<SearchPeriod, number> = { hour: 24, day: 30, month: 12, year: 5 }

export function isSearchPeriod(value: unknown): value is SearchPeriod {
  return typeof value === 'string' && (SEARCH_PERIODS as readonly string[]).includes(value)
}

/** The UTC start of the bucket containing `d`. Pure. */
export function bucketStart(d: Date, period: SearchPeriod): Date {
  const y = d.getUTCFullYear()
  const m = d.getUTCMonth()
  switch (period) {
    case 'hour':
      return new Date(Date.UTC(y, m, d.getUTCDate(), d.getUTCHours()))
    case 'day':
      return new Date(Date.UTC(y, m, d.getUTCDate()))
    case 'month':
      return new Date(Date.UTC(y, m, 1))
    case 'year':
      return new Date(Date.UTC(y, 0, 1))
  }
}

/** The previous bucket's start. Pure. */
function stepBack(d: Date, period: SearchPeriod): Date {
  switch (period) {
    case 'hour':
      return new Date(d.getTime() - 3_600_000)
    case 'day':
      return new Date(d.getTime() - DAY_MS)
    case 'month':
      return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1))
    case 'year':
      return new Date(Date.UTC(d.getUTCFullYear() - 1, 0, 1))
  }
}

/** Every bucket start for a period, oldest first, ending with the current one. Pure. */
export function bucketStarts(now: Date, period: SearchPeriod): Date[] {
  const starts = [bucketStart(now, period)]
  while (starts.length < BUCKETS[period]) starts.unshift(stepBack(starts[0], period))
  return starts
}

export type SearchBucket = { start: Date; impressions: number; clicks: number; avgPosition: number | null }

export async function searchAnalytics(profileId: string, period: SearchPeriod, now: Date = new Date()) {
  const starts = bucketStarts(now, period)
  const rows = await prisma.$queryRaw<{ bucket: Date; impressions: number; clicks: number; avg_position: number | null }[]>`
    SELECT date_trunc(${period}, "createdAt" AT TIME ZONE 'UTC') AS bucket,
           count(*) FILTER (WHERE kind = 'SEARCH_IMPRESSION')::int AS impressions,
           count(*) FILTER (WHERE kind = 'SEARCH_CLICK')::int AS clicks,
           avg(position) FILTER (WHERE kind = 'SEARCH_IMPRESSION')::float AS avg_position
      FROM coach_storefront_events
     WHERE "profileId" = ${profileId}
       AND kind IN ('SEARCH_IMPRESSION', 'SEARCH_CLICK')
       AND "createdAt" >= ${starts[0]}
     GROUP BY 1`
  const byStart = new Map(rows.map((r) => [new Date(r.bucket).getTime(), r]))
  const buckets: SearchBucket[] = starts.map((start) => {
    const r = byStart.get(start.getTime())
    return {
      start,
      impressions: r?.impressions ?? 0,
      clicks: r?.clicks ?? 0,
      avgPosition: r?.avg_position == null ? null : Math.round(r.avg_position * 10) / 10,
    }
  })
  const impressions = buckets.reduce((sum, b) => sum + b.impressions, 0)
  const clicks = buckets.reduce((sum, b) => sum + b.clicks, 0)
  // Weighted by impressions, so a busy bucket counts for more than a quiet one.
  const weighted = buckets.reduce((sum, b) => sum + (b.avgPosition ?? 0) * b.impressions, 0)
  return {
    period,
    buckets,
    totals: { impressions, clicks, avgPosition: impressions > 0 ? Math.round((weighted / impressions) * 10) / 10 : null },
  }
}

// ---------------------------------------------------------------------------
// Section 3: gigs performance
// ---------------------------------------------------------------------------

export type Rank = { position: number; of: number } | null

/** Her place among coaches with at least one click; null when she has none. Pure. */
export function rankOf(mine: number, others: number[]): Rank {
  if (mine <= 0) return null
  const field = others.filter((n) => n > 0)
  return { position: 1 + field.filter((n) => n > mine).length, of: field.length + 1 }
}

async function clicksByProfile(since: Date, profileIds?: string[]): Promise<Map<string, number>> {
  const rows = await prisma.coachStorefrontEvent.groupBy({
    by: ['profileId'],
    where: { kind: 'SEARCH_CLICK', createdAt: { gte: since }, ...(profileIds ? { profileId: { in: profileIds } } : {}) },
    _count: { _all: true },
  })
  return new Map(rows.map((r) => [r.profileId, r._count._all]))
}

async function countByTarget(profileId: string, kinds: Prisma.CoachStorefrontEventWhereInput['kind'], since: Date) {
  const rows = await prisma.coachStorefrontEvent.groupBy({
    by: ['targetKey'],
    where: { profileId, kind: kinds, createdAt: { gte: since } },
    _count: { _all: true },
    orderBy: { _count: { targetKey: 'desc' } },
    take: 20,
  })
  return rows.map((r) => ({ target: r.targetKey, count: r._count._all }))
}

export async function performanceAnalytics(profileId: string, now: Date = new Date()) {
  const since = new Date(now.getTime() - ANALYTICS_WINDOW_DAYS * DAY_MS)
  const profile = await prisma.coachProfile.findUnique({
    where: { id: profileId },
    select: { counselorId: true, specialties: true },
  })

  const [orderRows, allClicks, clicked, pages] = await Promise.all([
    profile?.counselorId
      ? prisma.coachProductOrder.groupBy({
          by: ['status'],
          where: { counselorId: profile.counselorId, status: { notIn: ['PENDING', 'CANCELLED'] } },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    clicksByProfile(since),
    countByTarget(profileId, 'SECTION_CLICK', since),
    countByTarget(profileId, { in: ['PROFILE_VIEW', 'PRODUCT_VIEW'] }, since),
  ])

  const orders: Record<string, number> = {}
  for (const r of orderRows) orders[r.status] = r._count._all
  const mine = allClicks.get(profileId) ?? 0
  const others = [...allClicks.entries()].filter(([id]) => id !== profileId).map(([, n]) => n)

  // Category = her first-listed specialty, compared with published coaches who
  // list it too. Unset specialty: no category to rank in.
  const category = profile?.specialties[0] ?? null
  let categoryRank: Rank = null
  if (category && mine > 0) {
    const peers = await prisma.coachProfile.findMany({
      where: { isPublished: true, specialties: { has: category }, id: { not: profileId } },
      select: { id: true },
    })
    categoryRank = rankOf(mine, peers.map((p) => allClicks.get(p.id) ?? 0))
  }

  return {
    windowDays: ANALYTICS_WINDOW_DAYS,
    orders: {
      total: Object.values(orders).reduce((a, b) => a + b, 0),
      inProgress: (orders.PAID ?? 0) + (orders.DELIVERING ?? 0) + (orders.DELIVERED ?? 0),
      completed: orders.ACCEPTED ?? 0,
      refunded: orders.REFUNDED ?? 0,
    },
    searchClicks: mine,
    overallRank: rankOf(mine, others),
    category,
    categoryRank,
    clicked: clicked.map((c) => ({ target: c.target ?? 'unknown', count: c.count })),
    // The storefront itself has no target; name it so the list reads.
    pages: pages.map((p) => ({ target: p.target ?? 'storefront', count: p.count })),
  }
}

// ---------------------------------------------------------------------------
// Sections 4 and 5: checkout and errors
// ---------------------------------------------------------------------------

export async function checkoutAnalytics(profileId: string, now: Date = new Date()) {
  const since = new Date(now.getTime() - ANALYTICS_WINDOW_DAYS * DAY_MS)
  const [byKind, stoppedAt] = await Promise.all([
    prisma.coachStorefrontEvent.groupBy({
      by: ['kind'],
      where: {
        profileId,
        createdAt: { gte: since },
        kind: { in: ['CHECKOUT_STARTED', 'CHECKOUT_ABANDONED', 'CHECKOUT_SUCCEEDED', 'CHECKOUT_FAILED'] },
      },
      _count: { _all: true },
    }),
    countByTarget(profileId, 'CHECKOUT_FAILED', since),
  ])
  const count = (kind: string) => byKind.find((r) => r.kind === kind)?._count._all ?? 0
  const abandoned = count('CHECKOUT_ABANDONED')
  return {
    windowDays: ANALYTICS_WINDOW_DAYS,
    started: count('CHECKOUT_STARTED'),
    succeeded: count('CHECKOUT_SUCCEEDED'),
    failed: count('CHECKOUT_FAILED'),
    abandoned,
    /** Where buyers stopped: each refusal stage, plus leaving the payment page. */
    stoppedAt: [
      ...stoppedAt.map((s) => ({ stage: (s.target ?? 'unknown').replace(/^stage:/, ''), count: s.count })),
      ...(abandoned > 0 ? [{ stage: 'payment-page', count: abandoned }] : []),
    ].sort((a, b) => b.count - a.count),
  }
}

export async function errorAnalytics(profileId: string, now: Date = new Date()) {
  const since = new Date(now.getTime() - ANALYTICS_WINDOW_DAYS * DAY_MS)
  const rows = await prisma.coachStorefrontEvent.groupBy({
    by: ['targetKey'],
    where: { profileId, kind: 'NOT_FOUND', createdAt: { gte: since } },
    _count: { _all: true },
    _max: { createdAt: true },
    orderBy: { _count: { targetKey: 'desc' } },
    take: 50,
  })
  return {
    windowDays: ANALYTICS_WINDOW_DAYS,
    missing: rows.map((r) => ({ target: r.targetKey ?? 'unknown', count: r._count._all, lastSeen: r._max.createdAt })),
  }
}

/**
 * My Bookings section 6: Improvement (spec 6.2).
 *
 * AI-suggested changes to ONE coach's storefront, generated from her own
 * captured numbers only. The agent never sees another coach's numbers -- the
 * aggregates below are built from rows scoped to her profile, and her rank
 * arrives as her own position and the size of the field, nothing more -- and
 * its charter forbids naming another coach or inventing benchmarks.
 *
 * Withheld entirely below SUGGESTION_EVENT_FLOOR events in the window: advice
 * from nothing would be invented advice, the same reason My Bookings shows
 * honest zeros.
 *
 * Each run is recorded on CoachCourseAiJob (kind STOREFRONT_SUGGESTIONS,
 * courseId null), reusing the course AI table's quota and history rather than
 * a second job table. Synchronous: it is one model call.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { suggestStorefrontImprovements, type StorefrontSuggestion } from '@/lib/ai/agents'
import { CourseBuilderError } from '@/lib/course-builder/errors'
import { ANALYTICS_WINDOW_DAYS, checkoutAnalytics, errorAnalytics, performanceAnalytics, searchAnalytics } from './analytics'

const DAY_MS = 86_400_000

/** Events in the window below which no suggestion is offered at all. */
export function suggestionEventFloor(env: NodeJS.ProcessEnv = process.env): number {
  const v = Number.parseInt(env.STOREFRONT_SUGGESTION_EVENT_FLOOR ?? '', 10)
  return Number.isInteger(v) && v >= 0 ? v : 50
}

/** Runs per coach per rolling 24 hours. */
export function suggestionDailyQuota(env: NodeJS.ProcessEnv = process.env): number {
  const v = Number.parseInt(env.STOREFRONT_SUGGESTIONS_DAILY ?? '', 10)
  return Number.isInteger(v) && v >= 0 ? v : 3
}

export async function recentEventCount(profileId: string, now: Date = new Date()): Promise<number> {
  return prisma.coachStorefrontEvent.count({
    where: { profileId, createdAt: { gte: new Date(now.getTime() - ANALYTICS_WINDOW_DAYS * DAY_MS) } },
  })
}

/**
 * Everything the agent is shown, for one coach. Exported so a test can pin
 * that it carries no other coach's id or numbers.
 */
export async function buildAggregates(profileId: string, now: Date = new Date()) {
  const [profile, search, perf, checkout, errors] = await Promise.all([
    prisma.coachProfile.findUnique({
      where: { id: profileId },
      select: {
        title: true,
        about: true,
        avatar: true,
        coverImage: true,
        specialties: true,
        languages: true,
        acceptingClients: true,
        startingRate: true,
        _count: {
          select: {
            products: { where: { visibility: 'PUBLISHED' } },
            services: { where: { isListed: true } },
          },
        },
      },
    }),
    searchAnalytics(profileId, 'day', now),
    performanceAnalytics(profileId, now),
    checkoutAnalytics(profileId, now),
    errorAnalytics(profileId, now),
  ])
  const impressions = search.totals.impressions
  return {
    windowDays: ANALYTICS_WINDOW_DAYS,
    page: {
      hasTitle: Boolean(profile?.title?.trim()),
      aboutLength: profile?.about?.trim().length ?? 0,
      hasPhoto: Boolean(profile?.avatar),
      hasCoverImage: Boolean(profile?.coverImage),
      specialties: profile?.specialties ?? [],
      languages: profile?.languages ?? [],
      acceptingClients: profile?.acceptingClients ?? false,
      hasStartingRate: profile?.startingRate != null,
      publishedProducts: profile?._count.products ?? 0,
      listedSessions: profile?._count.services ?? 0,
    },
    directory: {
      impressions,
      opens: search.totals.clicks,
      openRate: impressions > 0 ? Math.round((search.totals.clicks / impressions) * 1000) / 10 : null,
      averagePosition: search.totals.avgPosition,
      rankOverall: perf.overallRank,
      rankInCategory: perf.categoryRank,
      category: perf.category,
    },
    visits: perf.pages,
    clicks: perf.clicked,
    orders: perf.orders,
    checkout: {
      reachedPayment: checkout.started,
      paid: checkout.succeeded,
      leftPaymentPage: checkout.abandoned,
      stoppedBeforePaying: checkout.failed,
      stoppedAt: checkout.stoppedAt,
    },
    missingPages: errors.missing.map((m) => ({ target: m.target, count: m.count })),
  }
}

export type SuggestionsView =
  | { state: 'withheld'; events: number; floor: number }
  | { state: 'none'; events: number }
  | { state: 'ready'; events: number; suggestions: StorefrontSuggestion[]; generatedAt: Date }

/** What section 6 shows: withheld below the floor, else the latest run if any. */
export async function suggestionsView(profileId: string, userId: string, now: Date = new Date()): Promise<SuggestionsView> {
  const events = await recentEventCount(profileId, now)
  const floor = suggestionEventFloor()
  if (events < floor) return { state: 'withheld', events, floor }
  const latest = await prisma.coachCourseAiJob.findFirst({
    where: { requestedByUserId: userId, kind: 'STOREFRONT_SUGGESTIONS', status: 'SUCCEEDED' },
    orderBy: { createdAt: 'desc' },
    select: { result: true, finishedAt: true, createdAt: true },
  })
  const suggestions = (latest?.result as { suggestions?: StorefrontSuggestion[] } | null)?.suggestions
  if (!latest || !Array.isArray(suggestions)) return { state: 'none', events }
  return { state: 'ready', events, suggestions, generatedAt: latest.finishedAt ?? latest.createdAt }
}

/**
 * One run for the coach behind `userId`. Refuses (409) below the floor and
 * (429) past the daily quota; records every attempt, succeeded or failed, so
 * failures count towards the quota as they do for the course tools.
 */
export async function generateSuggestions(
  userId: string,
  agent: (aggregates: Record<string, unknown>) => Promise<StorefrontSuggestion[]> = suggestStorefrontImprovements,
  now: Date = new Date()
): Promise<StorefrontSuggestion[]> {
  const profile = await prisma.coachProfile.findUnique({ where: { userId }, select: { id: true } })
  if (!profile) throw new CourseBuilderError(403, 'You do not have a coach storefront yet.')

  const events = await recentEventCount(profile.id, now)
  if (events < suggestionEventFloor()) {
    throw new CourseBuilderError(409, 'There is not enough activity on your storefront yet for useful suggestions.')
  }
  const used = await prisma.coachCourseAiJob.count({
    where: { requestedByUserId: userId, kind: 'STOREFRONT_SUGGESTIONS', createdAt: { gte: new Date(now.getTime() - DAY_MS) } },
  })
  if (used >= suggestionDailyQuota()) {
    throw new CourseBuilderError(429, 'You have asked for suggestions as often as today allows. Try again tomorrow.')
  }

  const aggregates = await buildAggregates(profile.id, now)
  const job = await prisma.coachCourseAiJob.create({
    data: {
      requestedByUserId: userId,
      courseId: null,
      kind: 'STOREFRONT_SUGGESTIONS',
      status: 'RUNNING',
      input: aggregates as unknown as Prisma.InputJsonValue,
      total: 1,
      startedAt: now,
    },
    select: { id: true },
  })
  try {
    const suggestions = await agent(aggregates)
    await prisma.coachCourseAiJob.update({
      where: { id: job.id },
      data: { status: 'SUCCEEDED', progress: 1, result: { suggestions } as unknown as Prisma.InputJsonValue, finishedAt: new Date() },
    })
    return suggestions
  } catch (err) {
    await prisma.coachCourseAiJob.update({
      where: { id: job.id },
      data: { status: 'FAILED', error: (err instanceof Error ? `${err.name}: ${err.message}` : 'Unknown error').slice(0, 500), finishedAt: new Date() },
    })
    throw err
  }
}

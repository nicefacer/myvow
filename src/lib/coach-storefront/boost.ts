/**
 * Boosting a coach storefront (spec 6.4, My Bookings section 7).
 *
 * Off until the coach opts in from Settings. Once on, a boost goes through the
 * same PromotionRequest spine as events, programs and groups: she asks, the
 * moderation agent leaves an advisory flag, an admin approves, she picks an
 * admin-priced placement and pays through Stripe (promotion_fee), and the
 * webhook sets boostedUntil -- which lapses on its own.
 *
 * The boost fee is not the selling commission: it buys a position, charged up
 * front, once per boost period.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { PromotionStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { moderatePromotionRequest } from '@/lib/ai/agents'
import { CourseBuilderError } from '@/lib/course-builder/errors'

/** A request in one of these states is still in progress; a second waits for it. */
const OPEN_STATUSES: PromotionStatus[] = ['PENDING', 'APPROVED', 'CHANGES_REQUESTED', 'PAID']

async function ownProfile(userId: string) {
  const profile = await prisma.coachProfile.findUnique({
    where: { userId },
    select: { id: true, displayName: true, isPublished: true, boostOptIn: true },
  })
  if (!profile) throw new CourseBuilderError(403, 'You do not have a coach storefront yet.')
  return profile
}

export async function setBoostOptIn(userId: string, optIn: boolean): Promise<void> {
  const profile = await ownProfile(userId)
  await prisma.coachProfile.update({ where: { id: profile.id }, data: { boostOptIn: optIn } })
}

/**
 * Asks for a storefront boost. Refuses unless she has opted in, her storefront
 * is published (a boost into a 404 is money for nothing), and no earlier
 * request is still in progress.
 */
export async function requestCoachBoost(userId: string, note: string): Promise<{ id: string }> {
  const profile = await ownProfile(userId)
  if (!profile.boostOptIn) throw new CourseBuilderError(409, 'Turn on boosting in Settings first.')
  if (!profile.isPublished) throw new CourseBuilderError(409, 'Publish your storefront before boosting it.')
  const open = await prisma.promotionRequest.findFirst({
    where: { entityType: 'COACH_PROFILE', entityId: profile.id, status: { in: OPEN_STATUSES } },
    select: { id: true },
  })
  if (open) throw new CourseBuilderError(409, 'You already have a boost request in progress.')

  // Advisory only, as for every promotion: an admin still decides.
  const moderation = await moderatePromotionRequest({
    title: profile.displayName,
    details: note || 'Boost my coaching storefront in the MyVow directory.',
  })
  return prisma.promotionRequest.create({
    data: {
      userId,
      entityType: 'COACH_PROFILE',
      entityId: profile.id,
      details: { title: profile.displayName, description: note },
      status: 'PENDING',
      moderationFlag: moderation.flagged ? (moderation.reason ?? 'Flagged for review') : null,
    },
    select: { id: true },
  })
}

export type CoachBoostState = {
  optIn: boolean
  live: { placement: string; until: Date } | null
  request: { id: string; status: PromotionStatus; adminNote: string | null } | null
}

export async function coachBoostState(profileId: string, now: Date = new Date()): Promise<CoachBoostState> {
  const [profile, request] = await Promise.all([
    prisma.coachProfile.findUnique({
      where: { id: profileId },
      select: { boostOptIn: true, boostedUntil: true, boostPlacement: true },
    }),
    prisma.promotionRequest.findFirst({
      where: { entityType: 'COACH_PROFILE', entityId: profileId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true, adminNote: true },
    }),
  ])
  const live =
    profile?.boostedUntil && profile.boostPlacement && profile.boostedUntil > now
      ? { placement: profile.boostPlacement, until: profile.boostedUntil }
      : null
  return { optIn: profile?.boostOptIn ?? false, live, request }
}

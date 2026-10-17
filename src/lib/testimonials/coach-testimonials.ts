import { prisma } from '@/lib/prisma'
import { stripLinks } from '@/lib/text/strip-links'

/**
 * Create a CoachTestimonial. Links are removed silently from `body`; the row
 * is then written as-is.
 *
 * When `videoMediaId` is given it is validated here: it must be a READY
 * `testimonial-video` owned by the coach who owns `profileId`. (canReadMedia
 * opens a testimonial-video to anyone once a published testimonial references
 * it, so an unvalidated id would expose someone else's private video.)
 *
 * Authorization that the ACTING user owns `profileId` is still the CALLER's
 * responsibility.
 */
export async function createCoachTestimonial(input: {
  profileId: string
  body: string
  authorLabel: string
  videoMediaId?: string | null
  isPublished?: boolean
}) {
  if (input.videoMediaId) {
    const profile = await prisma.coachProfile.findUnique({
      where: { id: input.profileId },
      select: { userId: true },
    })
    if (!profile) throw new Error('Coach profile not found.')
    const media = await prisma.mediaObject.findUnique({ where: { id: input.videoMediaId } })
    if (
      !media ||
      media.ownerUserId !== profile.userId ||
      media.purpose !== 'testimonial-video' ||
      media.status !== 'READY'
    ) {
      throw new Error('Invalid video.')
    }
  }
  return prisma.coachTestimonial.create({
    data: {
      profileId: input.profileId,
      body: stripLinks(input.body).trim(),
      authorLabel: input.authorLabel,
      videoMediaId: input.videoMediaId ?? null,
      ...(input.isPublished === undefined ? {} : { isPublished: input.isPublished }),
    },
  })
}

/** One testimonial as the coach's own dashboard shows it. */
export interface CoachTestimonialRow {
  id: string
  body: string
  authorLabel: string
  isPublished: boolean
  hasVideo: boolean
  createdAt: string
}

/**
 * Every testimonial on a coach's storefront, newest first -- published and
 * not. The coach needs to see the unpublished ones: a storefront recording
 * lands unpublished for her to review, and a list that showed only the live
 * ones would hide exactly the ones waiting on her.
 *
 * Takes the profile id the CALLER has already established belongs to them.
 */
export async function listCoachTestimonials(profileId: string): Promise<CoachTestimonialRow[]> {
  const rows = await prisma.coachTestimonial.findMany({
    where: { profileId },
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: { id: true, body: true, authorLabel: true, isPublished: true, videoMediaId: true, createdAt: true },
  })
  return rows.map((r) => ({
    id: r.id,
    body: r.body,
    authorLabel: r.authorLabel,
    isPublished: r.isPublished,
    hasVideo: r.videoMediaId !== null,
    createdAt: r.createdAt.toISOString(),
  }))
}

/**
 * Publish or unpublish one testimonial, scoped to the coach who owns it.
 *
 * The profile id is part of the WHERE rather than checked first, so a
 * testimonial belonging to another coach matches nothing and reports the same
 * "not found" as an id that does not exist -- an id is never an oracle.
 */
export async function setCoachTestimonialPublished(
  profileId: string,
  testimonialId: string,
  isPublished: boolean
): Promise<boolean> {
  const { count } = await prisma.coachTestimonial.updateMany({
    where: { id: testimonialId, profileId },
    data: { isPublished },
  })
  return count === 1
}

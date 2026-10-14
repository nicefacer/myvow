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

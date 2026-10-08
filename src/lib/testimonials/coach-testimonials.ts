import { prisma } from '@/lib/prisma'
import { stripLinks } from '@/lib/text/strip-links'

/**
 * Create a CoachTestimonial. Links are removed silently from `body`; the row
 * is then written as-is.
 *
 * Authorization is the CALLER's responsibility: this helper does not check
 * that the acting user owns `profileId`, nor that `videoMediaId` is a READY
 * testimonial-video owned by that user. Gate both before calling.
 */
export async function createCoachTestimonial(input: {
  profileId: string
  body: string
  authorLabel: string
  videoMediaId?: string | null
  isPublished?: boolean
}) {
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

/**
 * Public read model for a coach's certifications and awards — the published ones
 * shown on their profile. `verified` is passed through so the page can label
 * self-reported vs verified; it is never inferred here.
 */

import { prisma } from '@/lib/prisma'

export async function getPublishedCredentials(profileId: string) {
  return prisma.coachCredential.findMany({
    where: { profileId, isPublished: true },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    select: {
      id: true,
      kind: true,
      title: true,
      issuer: true,
      issuedOn: true,
      expiresOn: true,
      verified: true,
      mediaObjectId: true,
      mediaObject: { select: { contentType: true } },
    },
  })
}

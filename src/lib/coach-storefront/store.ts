/**
 * Reading and writing a coach's own storefront.
 *
 * Every write is scoped to a profileId the caller already proved they own, so
 * nothing here re-checks ownership -- requireOwnerProfile is the only way in.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { type CoachStorefrontSectionKind, type CoachStorefrontTheme } from './sections'

export interface SectionInput {
  kind: CoachStorefrontSectionKind
  isVisible: boolean
  sortOrder: number
  settings: Record<string, unknown>
}

export interface StorefrontPatch {
  profile?: {
    displayName?: string
    title?: string
    about?: string
    avatar?: string | null
    coverImage?: string | null
    location?: string | null
    languages?: string[]
    specialties?: string[]
    /**
     * A decimal amount as a STRING, e.g. "120.50", or null to clear it.
     *
     * Prisma takes a string straight into the Decimal(10,2) column. Parsing it
     * to a float on the way in and back out again is where cents go missing.
     */
    startingRate?: string | null
    theme?: CoachStorefrontTheme
    acceptingClients?: boolean
  }
  sections?: SectionInput[]
  publish?: boolean
}

export async function readStorefront(profileId: string) {
  const [profile, sections] = await Promise.all([
    prisma.coachProfile.findUnique({
      where: { id: profileId },
      select: {
        handle: true,
        displayName: true,
        title: true,
        about: true,
        avatar: true,
        coverImage: true,
        location: true,
        languages: true,
        specialties: true,
        startingRate: true,
        theme: true,
        acceptingClients: true,
        isPublished: true,
      },
    }),
    prisma.coachStorefrontSection.findMany({
      where: { profileId },
      select: { kind: true, isVisible: true, sortOrder: true, settings: true },
      orderBy: { sortOrder: 'asc' },
    }),
  ])
  return {
    // startingRate is a Prisma Decimal, which neither JSON.stringify nor the
    // server/client boundary can carry. A plain decimal string survives both
    // and keeps the exact cents a float round trip would lose.
    profile: profile && { ...profile, startingRate: profile.startingRate?.toString() ?? null },
    sections,
  }
}

/**
 * Applies a patch in one transaction.
 *
 * A sections patch REPLACES the whole ordered list rather than updating rows
 * one at a time: a half-applied reorder would leave two sections sharing a
 * sortOrder, and the public page's order would then depend on sort stability.
 */
export async function updateStorefront(profileId: string, input: StorefrontPatch): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const data: Prisma.CoachProfileUpdateInput = { ...(input.profile ?? {}) }
    if (input.publish !== undefined) data.isPublished = input.publish
    if (Object.keys(data).length > 0) {
      await tx.coachProfile.update({ where: { id: profileId }, data })
    }

    if (input.sections) {
      await tx.coachStorefrontSection.deleteMany({ where: { profileId } })
      if (input.sections.length > 0) {
        await tx.coachStorefrontSection.createMany({
          data: input.sections.map((s) => ({
            profileId,
            kind: s.kind,
            isVisible: s.isVisible,
            sortOrder: s.sortOrder,
            settings: s.settings as Prisma.InputJsonValue,
          })),
        })
      }
    }
  })
}

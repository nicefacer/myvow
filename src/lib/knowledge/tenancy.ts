/**
 * Which denomination a request is for, and whether it is open for business.
 *
 * The denomination is the tenant boundary of the whole acquisition subsystem:
 * every contributor, resource, author, category, passage and prospect hangs
 * off one, and retrieval filters on it. So resolving it is done here, once,
 * from a slug, and never inferred from anything a client sends alongside the
 * work it wants done.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

/**
 * The first tenant.
 *
 * Named as a constant rather than looked up by name, because the seed script,
 * the portal's default route and the tests all have to agree on one slug, and
 * a typo between them produces an empty corpus rather than an error.
 */
export const FOUNDING_DENOMINATION_SLUG = 'churches-of-christ'

export interface DenominationView {
  id: string
  slug: string
  name: string
  shortName: string | null
  summary: string | null
  acceptingContributions: boolean
}

const SELECT = {
  id: true,
  slug: true,
  name: true,
  shortName: true,
  summary: true,
  acceptingContributions: true,
} as const

/** An active denomination by slug, or null. An inactive one does not exist. */
export async function denominationBySlug(slug: string): Promise<DenominationView | null> {
  const normalised = slug.trim().toLowerCase()
  if (!normalised) return null
  const row = await prisma.denomination.findFirst({
    where: { slug: normalised, isActive: true },
    select: SELECT,
  })
  return row
}

/** An active denomination by id, or null. */
export async function denominationById(id: string): Promise<DenominationView | null> {
  return prisma.denomination.findFirst({ where: { id, isActive: true }, select: SELECT })
}

/** Every active denomination, for the portal's tenant picker. */
export async function activeDenominations(): Promise<DenominationView[]> {
  return prisma.denomination.findMany({
    where: { isActive: true },
    orderBy: { name: 'asc' },
    select: SELECT,
  })
}

/**
 * Why an intake was refused, in words a contributor can act on.
 *
 * Two different refusals, kept apart deliberately. A denomination that does
 * not exist is a wrong link; one that has paused contributions is a real
 * tenant whose intake is closed, and telling a librarian who has just scanned
 * four hundred bulletins that their link is broken would be both wrong and
 * discouraging.
 */
export type IntakeVerdict =
  | { open: true; denomination: DenominationView }
  | { open: false; reason: 'UNKNOWN_DENOMINATION' | 'INTAKE_PAUSED'; message: string }

export async function intakeFor(slug: string): Promise<IntakeVerdict> {
  const denomination = await denominationBySlug(slug)
  if (!denomination) {
    return {
      open: false,
      reason: 'UNKNOWN_DENOMINATION',
      message: 'We could not find that fellowship. Check the link you followed.',
    }
  }
  if (!denomination.acceptingContributions) {
    return {
      open: false,
      reason: 'INTAKE_PAUSED',
      message: `${denomination.name} is not accepting new contributions at the moment. Material already contributed is unaffected.`,
    }
  }
  return { open: true, denomination }
}

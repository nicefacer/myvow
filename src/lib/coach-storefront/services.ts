/**
 * Session cards: a coach's CoachService rows.
 *
 * Until this existed, coachService.create appeared nowhere in src/, so the
 * Sessions cards on every storefront came from SAMPLE_COACHES and no coach
 * could create a real one.
 *
 * Reads for a service the caller does not own return null rather than
 * throwing, and the route turns that into a 404 -- a coach must not even learn
 * that another coach's service id exists.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

/** The service has escrow, package or retainer rows that restrict its deletion. */
export class ServiceInUseError extends Error {
  constructor() {
    super('This session has bookings, so it cannot be deleted.')
    this.name = 'ServiceInUseError'
  }
}

// SLIDING_SCALE and PACKAGE are excluded on purpose: they need min/max bounds or
// a session count that the session-card form does not collect.
export type ServicePricingModel = 'FIXED' | 'INTRO' | 'RETAINER'

export interface ServiceInput {
  title: string
  description: string | null
  priceCents: number
  currency: string
  pricingModel: ServicePricingModel
  durationMinutes: number | null
  durationLabel: string | null
  deliveryMode: string
  sortOrder: number
}

const SELECT = {
  id: true,
  title: true,
  description: true,
  priceCents: true,
  currency: true,
  pricingModel: true,
  durationMinutes: true,
  durationLabel: true,
  deliveryMode: true,
  sortOrder: true,
  isListed: true,
} as const

export async function listServices(profileId: string) {
  return prisma.coachService.findMany({
    where: { profileId },
    select: SELECT,
    orderBy: { sortOrder: 'asc' },
  })
}

export async function createService(profileId: string, input: ServiceInput) {
  return prisma.coachService.create({
    data: { profileId, ...input },
    select: SELECT,
  })
}

/** The updated service, or null when the caller does not own it. */
export async function updateService(
  profileId: string,
  serviceId: string,
  input: Partial<ServiceInput>
) {
  // updateMany scoped by profileId, so a row the caller does not own matches
  // nothing and count === 0 means 404. The read-back is owner-scoped as well, so
  // neither query can ever return or reveal another coach's row.
  const { count } = await prisma.coachService.updateMany({
    where: { id: serviceId, profileId },
    data: input,
  })
  if (count === 0) return null
  return prisma.coachService.findFirst({ where: { id: serviceId, profileId }, select: SELECT })
}

export async function deleteService(profileId: string, serviceId: string): Promise<boolean> {
  try {
    const { count } = await prisma.coachService.deleteMany({ where: { id: serviceId, profileId } })
    return count > 0
  } catch (err) {
    // Two relations to CoachService are onDelete: Restrict. P2003 is a foreign
    // key violation, P2014 a required-relation violation.
    if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === 'P2003' || err.code === 'P2014')) {
      throw new ServiceInUseError()
    }
    throw err
  }
}

/**
 * Slice 25c: the public directory reads for programs and events, shared by
 * the public pages and the coach dashboard so both show exactly what is live
 * on MyVow. Published rows only; boosted rows first, then newest/soonest.
 * Never throws: a directory that cannot load renders empty, not a 500.
 */
import { prisma } from '@/lib/prisma'

export interface DirectoryProgram {
  id: string
  slug: string
  title: string
  description: string
  category: string | null
  isFree: boolean
  priceCents: number
  currency: string
  deliveryMode: string | null
  location: string | null
  scheduleText: string | null
  startDate: string | null
  website: string | null
  contactInfo: string | null
  imageUrl: string | null
  featured: boolean
}

export interface DirectoryEvent {
  id: string
  slug: string
  title: string
  description: string
  eventType: string
  category: string
  startDate: string
  endDate: string
  location: string | null
  isFree: boolean
  featuredImage: string | null
  featured: boolean
}

/**
 * Currently-boosted rows first, the rest in query order. A stable sort on the
 * live flag, rather than ordering by boostedUntil in SQL, so an EXPIRED boost
 * does not keep a listing above the ones that never paid.
 */
export function featuredFirst<T extends { featured: boolean }>(rows: T[]): T[] {
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => Number(b.row.featured) - Number(a.row.featured) || a.i - b.i)
    .map(({ row }) => row)
}

export async function listPublishedPrograms(limit = 50, now: Date = new Date()): Promise<DirectoryProgram[]> {
  try {
    const rows = await prisma.programListing.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        id: true, slug: true, title: true, description: true, category: true, isFree: true,
        priceCents: true, currency: true, deliveryMode: true, location: true, scheduleText: true,
        startDate: true, website: true, contactInfo: true, imageUrl: true, boostedUntil: true,
      },
    })
    return featuredFirst(
      rows.map(({ boostedUntil, startDate, ...r }) => ({
        ...r,
        startDate: startDate ? startDate.toISOString() : null,
        featured: Boolean(boostedUntil && boostedUntil > now),
      }))
    )
  } catch {
    return []
  }
}

export async function listUpcomingEvents(limit = 50, now: Date = new Date()): Promise<DirectoryEvent[]> {
  try {
    const rows = await prisma.event.findMany({
      where: { status: { in: ['PUBLISHED', 'REGISTRATION_OPEN'] }, endDate: { gte: now } },
      orderBy: { startDate: 'asc' },
      take: limit,
      select: {
        id: true, slug: true, title: true, description: true, eventType: true, category: true,
        startDate: true, endDate: true, location: true, isFree: true, featuredImage: true, boostedUntil: true,
      },
    })
    return featuredFirst(
      rows.map(({ boostedUntil, startDate, endDate, ...r }) => ({
        ...r,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        featured: Boolean(boostedUntil && boostedUntil > now),
      }))
    )
  } catch {
    return []
  }
}

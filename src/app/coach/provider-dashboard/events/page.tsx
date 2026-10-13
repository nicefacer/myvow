import type { Metadata } from 'next'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { feeTierOptions } from '@/lib/coach/listings'
import { ListingManager, type DirectoryItem } from '@/components/coach/listings/ListingManager'

export const metadata: Metadata = { title: 'Events | MyVow Coach' }
export const dynamic = 'force-dynamic'

/**
 * The coach's events page.
 *
 * Shows what is on the public /events directory, and lets her create her own
 * and watch it through review. Same shape as the programs page, over Event
 * rather than ProgramListing.
 */
export default async function CoachEventsPage() {
  await requireUser('/auth/o/login')

  // Upcoming published events, matching what /api/events serves the public
  // page so the two agree.
  const events = await prisma.event.findMany({
    where: { status: 'PUBLISHED', startDate: { gte: new Date() } },
    orderBy: { startDate: 'asc' },
    take: 10,
    select: { title: true, description: true, slug: true, startDate: true, category: true },
  })

  const directory: DirectoryItem[] = events.map((row) => ({
    title: row.title,
    description: row.description,
    href: `/events/${row.slug}`,
    meta: `${row.category} · ${row.startDate.toLocaleDateString()}`,
  }))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-gray-900">Events</h1>
        <p className="mt-1 max-w-2xl text-sm text-gray-500">
          Create an event and submit it to the public directory. An admin reviews it first; a free
          event costs nothing to list, and a ticketed one only charges a fee once it has been
          approved.
        </p>
      </div>

      <ListingManager
        kind="EVENT"
        feeTiers={feeTierOptions()}
        directory={directory}
        directoryHref="/events"
        directoryLabel="Events"
      />
    </div>
  )
}

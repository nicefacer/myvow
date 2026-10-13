import type { Metadata } from 'next'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'
import { feeTierOptions } from '@/lib/coach/listings'
import { ListingManager, type DirectoryItem } from '@/components/coach/listings/ListingManager'

export const metadata: Metadata = { title: 'Programs | MyVow Coach' }
export const dynamic = 'force-dynamic'

/**
 * The coach's programs page.
 *
 * Shows what is on the public /programs directory, and lets her create her own
 * and watch it through review. Replaces an AICreator stub whose Submit button
 * toasted "sent to admin for approval" without sending anything anywhere.
 */
export default async function CoachProgramsPage() {
  await requireUser('/auth/o/login')

  // The published directory, as a coach would see it. Boosted first, matching
  // /api/programs so this page agrees with the page it is describing.
  const listings = await prisma.programListing.findMany({
    where: { status: 'PUBLISHED' },
    orderBy: [{ boostedUntil: 'desc' }, { createdAt: 'desc' }],
    take: 10,
    select: { title: true, description: true, category: true, slug: true },
  })

  const directory: DirectoryItem[] = listings.map((row) => ({
    title: row.title,
    description: row.description,
    href: '/programs',
    meta: row.category,
  }))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-gray-900">Programs</h1>
        <p className="mt-1 max-w-2xl text-sm text-gray-500">
          Create a program and submit it to the public directory. An admin reviews it first; a free
          program costs nothing to list, and a paid one only charges a fee once it has been
          approved.
        </p>
      </div>

      <ListingManager
        kind="PROGRAM"
        feeTiers={feeTierOptions()}
        directory={directory}
        directoryHref="/programs"
        directoryLabel="Programs"
      />
    </div>
  )
}

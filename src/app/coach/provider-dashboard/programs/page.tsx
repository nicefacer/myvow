import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { listPublishedPrograms } from '@/lib/listings/directory'
import { ProgramDirectory } from '@/components/listings/ProgramDirectory'
import { ListingWorkspace } from '@/components/listings/ListingWorkspace'

export const metadata: Metadata = { title: 'Programs | MyVow Coach' }
export const dynamic = 'force-dynamic'

/** Slice 25c: the coach creates, views and posts programs; approved ones list on /programs. */
export default async function CoachProgramsPage() {
  await requireUser('/auth/o/login')
  const programs = await listPublishedPrograms()
  return <ListingWorkspace kind="PROGRAM" directory={<ProgramDirectory programs={programs} />} />
}

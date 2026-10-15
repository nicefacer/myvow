import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { listUpcomingEvents } from '@/lib/listings/directory'
import { EventDirectory } from '@/components/listings/EventDirectory'
import { ListingWorkspace } from '@/components/listings/ListingWorkspace'

export const metadata: Metadata = { title: 'Events | MyVow Coach' }
export const dynamic = 'force-dynamic'

/** Slice 25c: the coach creates, views and posts events; approved ones list on /events. */
export default async function CoachEventsPage() {
  await requireUser('/auth/o/login')
  const events = await listUpcomingEvents()
  return <ListingWorkspace kind="EVENT" directory={<EventDirectory events={events} />} />
}

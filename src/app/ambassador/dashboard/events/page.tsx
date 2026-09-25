import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { EventsHub } from '@/components/events/EventsHub'

export const metadata: Metadata = { title: 'Events · MyVow' }
export const dynamic = 'force-dynamic'

export default async function AmbassadorEventsPage() {
  await requireUser('/auth/a/login')
  return <EventsHub basePath="/ambassador/dashboard" />
}

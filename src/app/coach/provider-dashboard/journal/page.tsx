import type { Metadata } from 'next'
import { JournalPanel } from '@/components/journal/JournalPanel'
import { requireUser } from '@/lib/session'

export const metadata: Metadata = {
  title: 'Journal · MyVow',
}

export const dynamic = 'force-dynamic'

export default async function DashboardJournalPage() {
  const user = await requireUser('/auth/o/login')
  return <JournalPanel userId={user.id} chrome="embedded" />
}

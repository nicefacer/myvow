import type { Metadata } from 'next'
import { JournalPanel } from '@/components/journal/JournalPanel'
import { requireUser } from '@/lib/session'

export const metadata: Metadata = {
  // A member's private journal. Behind requireUser, and nothing here is public.
  robots: { index: false, follow: true },
  title: 'Your Private Journal · MyVow',
  description: 'A private space to document your thoughts, progress and milestones.',
}

export const dynamic = 'force-dynamic'

export default async function PrivateJournalPage() {
  const user = await requireUser()
  return <JournalPanel userId={user.id} />
}

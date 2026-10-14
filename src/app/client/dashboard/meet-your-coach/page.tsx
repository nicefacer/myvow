import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { MeetYourCoachPanel } from '@/components/coach/MeetYourCoachPanel'

export const metadata: Metadata = { title: 'Meet your coach · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientMeetYourCoachPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>
}) {
  await requireUser('/auth/c/login')
  const { view } = await searchParams
  return (
    <MeetYourCoachPanel
      embedded
      basePath="/client/dashboard/meet-your-coach"
      view={view === 'services' ? 'services' : 'coaches'}
    />
  )
}

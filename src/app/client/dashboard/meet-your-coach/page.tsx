import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { MeetYourCoachPanel } from '@/components/coach/MeetYourCoachPanel'

export const metadata: Metadata = { title: 'Meet your coach · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientMeetYourCoachPage() {
  await requireUser('/auth/c/login')
  return <MeetYourCoachPanel embedded basePath="/client/dashboard/meet-your-coach" />
}

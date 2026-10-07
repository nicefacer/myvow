import { requireUser } from '@/lib/session'
import { ScheduleWorkspace } from '@/components/coach/schedule/ScheduleWorkspace'

export const metadata = { title: 'My Schedule | MyVow' }

export const dynamic = 'force-dynamic'

/**
 * The coach's own schedule: appointments (with engaged clients or coach-only),
 * weekly availability and time off. Data comes from /api/coach/schedule/*.
 */
export default async function CoachSchedulePage() {
  await requireUser('/auth/o/login')
  return <ScheduleWorkspace />
}

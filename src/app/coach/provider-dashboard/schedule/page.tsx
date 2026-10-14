import { requireUser } from '@/lib/session'
import { ScheduleWorkspace } from '@/components/coach/schedule/ScheduleWorkspace'
import { BookingRequestsPanel } from '@/components/coach/schedule/BookingRequestsPanel'
import { listCoachBookingRequests } from '@/lib/coach/booking'

export const metadata = { title: 'My Schedule | MyVow' }

export const dynamic = 'force-dynamic'

/**
 * The coach's own schedule: pending client booking requests, appointments (with
 * engaged clients or coach-only), weekly availability and time off. Calendar data
 * comes from /api/coach/schedule/*.
 */
export default async function CoachSchedulePage() {
  const user = await requireUser('/auth/o/login')
  const pending = await listCoachBookingRequests(user.id, 'PENDING')
  return (
    <div className="space-y-6">
      <BookingRequestsPanel
        requests={pending.map((r) => ({
          id: r.id,
          serviceTitle: r.serviceTitle,
          clientDisplayName: r.clientDisplayName,
          startAt: r.startAt.toISOString(),
          endAt: r.endAt.toISOString(),
          note: r.note,
        }))}
      />
      <ScheduleWorkspace />
    </div>
  )
}

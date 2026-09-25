import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { getUserPlan } from '@/lib/plans'
import { SupportTickets } from '@/components/support/SupportTickets'

export const metadata: Metadata = { title: 'Support · MyVow' }
export const dynamic = 'force-dynamic'

export default async function StaffSupportPage() {
  const user = await requireUser('/auth/s/login')
  const plan = await getUserPlan(user.id)
  const isStaff = ['STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(user.role)
  return (
    <SupportTickets currentPlan={plan} upgradeHref="/staff/dashboard/upgrade" isStaff={isStaff} />
  )
}

import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { getUserPlan } from '@/lib/plans'
import { SupportTickets } from '@/components/support/SupportTickets'

export const metadata: Metadata = { title: 'Support · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientSupportPage() {
  const user = await requireUser('/auth/c/login')
  const plan = await getUserPlan(user.id)
  return <SupportTickets currentPlan={plan} upgradeHref="/client/dashboard/upgrade" />
}

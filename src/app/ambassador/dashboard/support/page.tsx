import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { getUserPlan } from '@/lib/plans'
import { SupportTickets } from '@/components/support/SupportTickets'

export const metadata: Metadata = { title: 'Support · MyVow' }
export const dynamic = 'force-dynamic'

export default async function AmbassadorSupportPage() {
  const user = await requireUser('/auth/a/login')
  const plan = await getUserPlan(user.id)
  return <SupportTickets currentPlan={plan} upgradeHref="/ambassador/dashboard/upgrade" />
}

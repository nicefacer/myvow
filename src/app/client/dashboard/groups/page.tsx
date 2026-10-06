import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { getUserPlan } from '@/lib/plans'
import { GroupsHub } from '@/components/groups/GroupsHub'

export const metadata: Metadata = { title: 'Groups · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientGroupsPage() {
  const user = await requireUser('/auth/c/login')
  const plan = await getUserPlan(user.id)
  return <GroupsHub currentPlan={plan} upgradeHref="/client/dashboard/upgrade" basePath="/client/dashboard" />
}

import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { getUserPlan } from '@/lib/plans'
import { GroupsHub } from '@/components/groups/GroupsHub'

export const metadata: Metadata = { title: 'Groups · MyVow' }
export const dynamic = 'force-dynamic'

export default async function AmbassadorGroupsPage() {
  const user = await requireUser('/auth/a/login')
  const plan = await getUserPlan(user.id)
  return <GroupsHub currentPlan={plan} upgradeHref="/ambassador/dashboard/upgrade" basePath="/ambassador/dashboard" />
}

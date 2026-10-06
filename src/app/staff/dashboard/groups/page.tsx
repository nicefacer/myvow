import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { getUserPlan } from '@/lib/plans'
import { GroupsHub } from '@/components/groups/GroupsHub'

export const metadata: Metadata = { title: 'Groups · MyVow' }
export const dynamic = 'force-dynamic'

export default async function StaffGroupsPage() {
  const user = await requireUser('/auth/s/login')
  const plan = await getUserPlan(user.id)
  return <GroupsHub currentPlan={plan} upgradeHref="/staff/dashboard/upgrade" basePath="/staff/dashboard" />
}

import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { GroupsHub } from '@/components/groups/GroupsHub'

export const metadata: Metadata = { title: 'Groups · MyVow' }
export const dynamic = 'force-dynamic'

export default async function AmbassadorGroupsPage() {
  await requireUser('/auth/a/login')
  return <GroupsHub />
}

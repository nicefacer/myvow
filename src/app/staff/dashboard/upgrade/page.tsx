import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { getUserPlan } from '@/lib/plans'
import { UpgradePanel } from '@/components/plans/UpgradePanel'

export const metadata: Metadata = { title: 'Upgrade · MyVow' }
export const dynamic = 'force-dynamic'

export default async function StaffUpgradePage() {
  const user = await requireUser('/auth/s/login')
  const plan = await getUserPlan(user.id)
  return <UpgradePanel currentPlan={plan} />
}

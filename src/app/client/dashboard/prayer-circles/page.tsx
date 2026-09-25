import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { getUserPlan } from '@/lib/plans'
import { PrayerCirclesHub } from '@/components/prayer-circles/PrayerCirclesHub'

export const metadata: Metadata = { title: 'Prayer Circles · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientPrayerCirclesPage() {
  const user = await requireUser('/auth/c/login')
  const plan = await getUserPlan(user.id)
  return <PrayerCirclesHub currentPlan={plan} upgradeHref="/client/dashboard/upgrade" />
}

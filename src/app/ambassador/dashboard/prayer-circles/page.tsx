import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { getUserPlan } from '@/lib/plans'
import { PrayerCirclesHub } from '@/components/prayer-circles/PrayerCirclesHub'

export const metadata: Metadata = { title: 'Prayer Circles · MyVow' }
export const dynamic = 'force-dynamic'

export default async function AmbassadorPrayerCirclesPage() {
  const user = await requireUser('/auth/a/login')
  const plan = await getUserPlan(user.id)
  return <PrayerCirclesHub currentPlan={plan} upgradeHref="/ambassador/dashboard/upgrade" />
}

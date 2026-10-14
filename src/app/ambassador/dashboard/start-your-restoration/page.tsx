import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { StartYourRestorationComingSoon } from '@/components/restoration/StartYourRestorationComingSoon'

export const metadata: Metadata = { title: 'Start Your Restoration · MyVow' }
export const dynamic = 'force-dynamic'

export default async function AmbassadorStartYourRestorationPage() {
  await requireUser('/auth/a/login')
  return <StartYourRestorationComingSoon />
}

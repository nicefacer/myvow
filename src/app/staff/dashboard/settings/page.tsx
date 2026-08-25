import type { Metadata } from 'next'
import { AccountSettings } from '@/components/account/AccountSettings'
import { requireUser } from '@/lib/session'

export const metadata: Metadata = { title: 'Settings · MyVow' }

export const dynamic = 'force-dynamic'

export default async function StaffSettingsPage() {
  const user = await requireUser('/auth/s/login')
  return <AccountSettings userId={user.id} />
}

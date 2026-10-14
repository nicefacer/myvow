import type { Metadata } from 'next'
import { AccountSettings } from '@/components/account/AccountSettings'
import { requireUser } from '@/lib/session'

export const metadata: Metadata = {
  title: 'Settings · MyVow',
}

export const dynamic = 'force-dynamic'

export default async function SettingsPage() {
  const user = await requireUser('/auth/c/login')
  return <AccountSettings userId={user.id} transactionsHref="/client/dashboard/settings/transactions" />
}

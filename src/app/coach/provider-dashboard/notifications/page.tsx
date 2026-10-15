import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { NotificationCenter } from '@/components/notifications/NotificationCenter'

export const metadata: Metadata = { title: 'Notifications | MyVow' }
export const dynamic = 'force-dynamic'

export default async function NotificationsPage() {
  const user = await requireUser('/auth/o/login')
  return <NotificationCenter role={user.role} settingsHref="/coach/provider-dashboard/settings" />
}

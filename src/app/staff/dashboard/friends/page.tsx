import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { FriendsHub } from '@/components/friends/FriendsHub'

export const metadata: Metadata = { title: 'Friends · MyVow' }
export const dynamic = 'force-dynamic'

export default async function StaffFriendsPage() {
  const user = await requireUser('/auth/s/login')
  return <FriendsHub basePath="/staff/dashboard" currentUserId={user.id} />
}

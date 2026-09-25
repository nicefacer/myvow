import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { FriendsHub } from '@/components/friends/FriendsHub'

export const metadata: Metadata = { title: 'Friends · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientFriendsPage() {
  const user = await requireUser('/auth/c/login')
  return <FriendsHub basePath="/client/dashboard" currentUserId={user.id} />
}

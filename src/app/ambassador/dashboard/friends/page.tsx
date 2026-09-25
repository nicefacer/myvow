import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { FriendsHub } from '@/components/friends/FriendsHub'

export const metadata: Metadata = { title: 'Friends · MyVow' }
export const dynamic = 'force-dynamic'

export default async function AmbassadorFriendsPage() {
  const user = await requireUser('/auth/a/login')
  return <FriendsHub basePath="/ambassador/dashboard" currentUserId={user.id} />
}

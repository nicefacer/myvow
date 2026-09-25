import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { FriendsComingSoon } from '@/components/friends/FriendsComingSoon'

export const metadata: Metadata = { title: 'Friends · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientFriendsPage() {
  await requireUser('/auth/c/login')
  return <FriendsComingSoon />
}

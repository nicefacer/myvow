import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireOversightUser } from '@/lib/groups/oversight'
import { GroupOversightView } from '@/components/oversight/GroupOversightView'

export const metadata: Metadata = { title: 'Group Oversight | MyVow' }
export const dynamic = 'force-dynamic'

export default async function GroupOversightPage() {
  // Role re-read from the database; anything ineligible is a 404, never a 403.
  const user = await requireOversightUser()
  if (!user) notFound()
  return <GroupOversightView />
}

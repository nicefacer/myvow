import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireOversightUser } from '@/lib/groups/oversight'
import { GroupOversightPanel } from '@/components/oversight/GroupOversightPanel'

export const metadata: Metadata = { title: 'Group Oversight | MyVow Ambassador' }
export const dynamic = 'force-dynamic'

/** Group oversight, inside the ambassador portal. Fail-closed, as before. */
export default async function AmbassadorGroupOversightPage() {
  const user = await requireOversightUser()
  if (!user) notFound()
  return <GroupOversightPanel />
}

import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireOversightUser } from '@/lib/groups/oversight'
import { GroupOversightTable } from '@/components/oversight/GroupOversightTable'

export const metadata: Metadata = { title: 'Group Oversight | MyVow' }
export const dynamic = 'force-dynamic'

export default async function GroupOversightPage() {
  const user = await requireOversightUser()
  if (!user) notFound()
  return (
    <div className="mx-auto max-w-5xl p-6">
      <h1 className="mb-1 text-2xl font-bold text-mv-plum">Group Oversight</h1>
      <p className="mb-6 text-slate-500">
        Activity counts for listed groups. Member identities and private posts are never shown here.
        If something looks wrong, flag the group and an administrator will review it.
      </p>
      <GroupOversightTable />
    </div>
  )
}

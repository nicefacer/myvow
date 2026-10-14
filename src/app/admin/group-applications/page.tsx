import type { Metadata } from 'next'
import { GroupApplicationsAdminTable } from '@/components/admin/GroupApplicationsAdminTable'

export const metadata: Metadata = { title: 'Group Applications | MyVow Admin' }
export const dynamic = 'force-dynamic'

export default function AdminGroupApplicationsPage() {
  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-mv-plum mb-1">Group Applications</h1>
      <p className="text-slate-500 mb-6">
        Review paid members&apos; requests to lead a new group. Approving an application creates the
        group (listed in the public directory) with the applicant as owner; rejecting records a note
        and creates nothing.
      </p>
      <GroupApplicationsAdminTable />
    </div>
  )
}

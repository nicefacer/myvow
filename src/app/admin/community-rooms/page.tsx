import type { Metadata } from 'next'
import { CommunityRoomsAdminTable } from '@/components/admin/CommunityRoomsAdminTable'

export const metadata: Metadata = { title: 'Community Rooms | MyVow Admin' }
export const dynamic = 'force-dynamic'

export default function AdminCommunityRoomsPage() {
  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-mv-plum mb-1">Community Rooms</h1>
      <p className="text-slate-500 mb-6">
        Create, rename, reorder, and hide the rooms members post into, and assign a manager who moderates
        each one. The four default rooms are seeded automatically and can be edited here like any other room.
      </p>
      <CommunityRoomsAdminTable />
    </div>
  )
}

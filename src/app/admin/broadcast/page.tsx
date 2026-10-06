import type { Metadata } from 'next'
import { BroadcastForm } from '@/components/admin/BroadcastForm'

export const metadata: Metadata = { title: 'Broadcast | MyVow Admin' }
export const dynamic = 'force-dynamic'

export default function AdminBroadcastPage() {
  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-mv-plum mb-1">Broadcast</h1>
      <p className="text-slate-500 mb-6">
        Send an announcement to every member. It always appears in their in-app notifications; email and push
        follow each person&apos;s own notification preferences for announcements.
      </p>
      <BroadcastForm />
    </div>
  )
}

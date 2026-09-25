import type { Metadata } from 'next'
import { PrayerCircleAdmin } from '@/components/admin/PrayerCircleAdmin'

export const metadata: Metadata = { title: 'Prayer Circles | MyVow Admin' }
export const dynamic = 'force-dynamic'

export default function AdminPrayerCirclesPage() {
  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-mv-plum mb-1">Prayer Circles</h1>
      <p className="text-slate-500 mb-6">Create and manage Miracle Mirror prayer circles.</p>
      <PrayerCircleAdmin />
    </div>
  )
}

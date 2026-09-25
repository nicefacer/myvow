import type { Metadata } from 'next'
import { CommunityModerationQueue } from '@/components/admin/CommunityModerationQueue'

export const metadata: Metadata = { title: 'Community Moderation | MyVow Admin' }
export const dynamic = 'force-dynamic'

export default function AdminCommunityModerationPage() {
  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-mv-plum mb-1">Community Moderation</h1>
      <p className="text-slate-500 mb-6">
        Content the moderation agent flagged as sensitive rather than removing outright. Off-policy
        content is already auto-removed and never reaches this queue.
      </p>
      <CommunityModerationQueue />
    </div>
  )
}

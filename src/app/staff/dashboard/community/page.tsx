import type { Metadata } from 'next'
import { CommunityPanel } from '@/components/community/CommunityPanel'
import { requireUser } from '@/lib/session'

export const metadata: Metadata = { title: 'Community · MyVow' }

export const dynamic = 'force-dynamic'

export default async function StaffCommunityPage() {
  await requireUser('/auth/s/login')
  return (
    <CommunityPanel
      chrome="embedded"
      basePath="/staff/dashboard"
      communityBasePath="/staff/dashboard/community"
    />
  )
}

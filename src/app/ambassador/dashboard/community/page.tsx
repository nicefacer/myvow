import type { Metadata } from 'next'
import { CommunityPanel } from '@/components/community/CommunityPanel'
import { requireUser } from '@/lib/session'

export const metadata: Metadata = {
  title: 'Community · MyVow',
}

export const dynamic = 'force-dynamic'

export default async function DashboardCommunityPage() {
  await requireUser('/auth/a/login')
  return (
    <CommunityPanel
      chrome="embedded"
      basePath="/ambassador/dashboard"
      communityBasePath="/ambassador/dashboard/community"
    />
  )
}

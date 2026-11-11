import type { Metadata } from 'next'
import { CommunityPanel } from '@/components/community/CommunityPanel'
import { requireUser } from '@/lib/session'
import { companyUrl } from '@/lib/company'

export const metadata: Metadata = {
  alternates: { canonical: companyUrl('/community') },
  title: 'Community · MyVow',
  description: 'Moderated, stage-specific rooms for people walking through restoration together.',
}

export const dynamic = 'force-dynamic'

export default async function CommunityPage() {
  await requireUser()
  return <CommunityPanel />
}

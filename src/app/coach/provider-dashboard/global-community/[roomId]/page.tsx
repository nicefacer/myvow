import type { Metadata } from 'next'
import { CommunityRoomPanel } from '@/components/community/CommunityRoomPanel'
import { requireUser } from '@/lib/session'

export const metadata: Metadata = {
  title: 'Community Room · MyVow',
}

export const dynamic = 'force-dynamic'

export default async function CoachGlobalCommunityRoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params
  const user = await requireUser('/auth/o/login')
  return (
    <CommunityRoomPanel
      roomId={roomId}
      userId={user.id}
      chrome="embedded"
      communityBasePath="/coach/provider-dashboard/global-community"
    />
  )
}

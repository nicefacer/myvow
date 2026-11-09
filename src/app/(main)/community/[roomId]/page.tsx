import { CommunityRoomPanel } from '@/components/community/CommunityRoomPanel'
import { requireUser } from '@/lib/session'
import { noindexMetadata } from '@/lib/seo'

/**
 * Members' conversations, behind requireUser. Never for the index.
 */
export const metadata = noindexMetadata('Community room')

export const dynamic = 'force-dynamic'

export default async function CovenantCommunityRoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params
  const user = await requireUser('/auth/c/login')
  return <CommunityRoomPanel roomId={roomId} userId={user.id} />
}

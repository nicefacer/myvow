import { CommunityRoomPanel } from '@/components/community/CommunityRoomPanel'
import { requireUser } from '@/lib/session'

export const dynamic = 'force-dynamic'

export default async function CovenantCommunityRoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params
  const user = await requireUser('/auth/c/login')
  return <CommunityRoomPanel roomId={roomId} userId={user.id} />
}

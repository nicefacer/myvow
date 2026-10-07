import { getCoachByHandle } from '@/lib/coach-directory'
import { CoachProfileView } from '@/components/coach/CoachProfileView'

// Published profiles should appear as soon as they go live.
export const dynamic = 'force-dynamic'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>
}) {
  const { handle } = await params
  const coach = await getCoachByHandle(handle)
  if (!coach) return { title: 'Coach not found · MyVow' }
  return {
    title: `${coach.name} · MyVow`,
    description: coach.about,
  }
}

export default async function CoachProfilePage({
  params,
}: {
  params: Promise<{ handle: string }>
}) {
  const { handle } = await params
  return <CoachProfileView handle={handle} />
}

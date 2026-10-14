import { getCoachByHandle } from '@/lib/coach-directory'
import { CoachProfileView } from '@/components/coach/CoachProfileView'
import { parsePosition } from '@/lib/coach-storefront/events'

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
  searchParams,
}: {
  params: Promise<{ handle: string }>
  searchParams: Promise<{ pos?: string | string[] }>
}) {
  const { handle } = await params
  const { pos } = await searchParams
  return <CoachProfileView handle={handle} searchPosition={parsePosition(pos)} />
}

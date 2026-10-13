import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { CoachProfileView } from '@/components/coach/CoachProfileView'
import { parsePosition } from '@/lib/coach-storefront/events'

export const metadata: Metadata = { title: 'Meet your coach · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientCoachProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ handle: string }>
  searchParams: Promise<{ pos?: string | string[] }>
}) {
  await requireUser('/auth/c/login')
  const { handle } = await params
  const { pos } = await searchParams
  return (
    <CoachProfileView
      handle={handle}
      searchPosition={parsePosition(pos)}
      embedded
      basePath="/client/dashboard/meet-your-coach"
    />
  )
}

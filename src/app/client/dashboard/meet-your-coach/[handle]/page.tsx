import type { Metadata } from 'next'
import { requireUser } from '@/lib/session'
import { CoachProfileView } from '@/components/coach/CoachProfileView'

export const metadata: Metadata = { title: 'Meet your coach · MyVow' }
export const dynamic = 'force-dynamic'

export default async function ClientCoachProfilePage({
  params,
}: {
  params: Promise<{ handle: string }>
}) {
  await requireUser('/auth/c/login')
  const { handle } = await params
  return (
    <CoachProfileView
      handle={handle}
      embedded
      basePath="/client/dashboard/meet-your-coach"
    />
  )
}

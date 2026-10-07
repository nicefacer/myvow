import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireUser } from '@/lib/session'
import { assertHasCoach } from '@/lib/coach/my-coaches'
import { coachStudentHub } from '@/lib/coach/student-hub'
import { CoachStudentHub } from '@/components/coach/CoachStudentHub'

export const metadata: Metadata = { title: 'My coach - MyVow' }
export const dynamic = 'force-dynamic'

export default async function MyCoachHubPage({
  params,
}: {
  params: Promise<{ handle: string }>
}) {
  const user = await requireUser('/auth/c/login')
  const { handle } = await params

  // Fails closed: a coach the client has not engaged is a 404 (no probing).
  let coach
  try {
    coach = await assertHasCoach(user.id, handle)
  } catch (e) {
    if ((e as { status?: number })?.status === 404) notFound()
    throw e
  }

  const hub = await coachStudentHub(user.id, coach.coachProfileId)
  if (!hub) notFound()

  return <CoachStudentHub coach={coach} hub={hub} currentUserId={user.id} />
}

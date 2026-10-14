import type { Metadata } from 'next'
import { AccountSettings } from '@/components/account/AccountSettings'
import { CoachForumSettings } from '@/components/coach/forum/CoachForumSettings'
import { CoachBoostSettings } from '@/components/coach/boost/CoachBoostSettings'
import { prisma } from '@/lib/prisma'
import { requireUser } from '@/lib/session'

export const metadata: Metadata = {
  title: 'Settings · MyVow',
}

export const dynamic = 'force-dynamic'

export default async function CoachSettingsPage() {
  const user = await requireUser('/auth/o/login')
  const profile = await prisma.coachProfile.findUnique({
    where: { userId: user.id },
    select: { id: true, boostOptIn: true },
  })
  return (
    <>
      {profile ? <CoachBoostSettings initialOptIn={profile.boostOptIn} /> : null}
      {profile ? <CoachForumSettings /> : null}
      <AccountSettings userId={user.id} />
    </>
  )
}

import type { Metadata } from 'next'
import { CoachDirectory } from '@/components/coach/CoachDirectory'
import { getCoaches, specialtiesFrom } from '@/lib/coach-directory'
import { MarketplaceInvitation } from '@/components/coach/MarketplaceInvitation'

export const metadata: Metadata = {
  title: 'Meet your coach · MyVow',
  description:
    'Trained counsellors and coaches who walk with couples through restoration.',
}

// Published profiles should appear as soon as they go live.
export const dynamic = 'force-dynamic'

export default async function MeetYourCoachPage() {
  const { coaches, usingSamples } = await getCoaches()

  return (
    <>
      <CoachDirectory
        coaches={coaches}
        specialties={specialtiesFrom(coaches)}
        usingSamples={usingSamples}
      />
      <MarketplaceInvitation />
    </>
  )
}

import type { Metadata } from 'next'
import { MeetYourCoachPanel } from '@/components/coach/MeetYourCoachPanel'
import { MarketplaceSummaryCard } from '@/components/coach/MarketplaceSummaryCard'

export const metadata: Metadata = {
  title: 'Meet your coach · MyVow',
  description:
    'Trained counsellors and coaches who walk with couples through restoration.',
}

// Published profiles should appear as soon as they go live.
export const dynamic = 'force-dynamic'

export default function MeetYourCoachPage() {
  return <MeetYourCoachPanel sideCard={<MarketplaceSummaryCard />} />
}

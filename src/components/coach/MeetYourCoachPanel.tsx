import { CoachDirectory } from '@/components/coach/CoachDirectory'
import { getCoaches, specialtiesFrom } from '@/lib/coach-directory'
import { recordEvents } from '@/lib/coach-storefront/events'

/**
 * The "Meet your coach" marketplace listing, shared by the public storefront
 * (coach/(main)/meet-your-coach) and the client dashboard. `basePath` is where
 * the storefront is mounted, so coach links stay inside that tree.
 */
export async function MeetYourCoachPanel({
  basePath = '/coach/meet-your-coach',
  embedded = false,
  sideCard,
}: {
  basePath?: string
  embedded?: boolean
  sideCard?: React.ReactNode
}) {
  const { coaches, usingSamples } = await getCoaches()

  // Spec 6.1: every published coach on this render gets a SEARCH_IMPRESSION at
  // her 1-based position. Samples are not coaches and are never recorded.
  // Best-effort: a failed write never blocks the directory.
  if (!usingSamples) {
    await recordEvents(
      coaches.map((coach, index) => ({ profileId: coach.id, kind: 'SEARCH_IMPRESSION' as const, position: index + 1 }))
    )
  }

  return (
    <CoachDirectory
      coaches={coaches}
      specialties={specialtiesFrom(coaches)}
      usingSamples={usingSamples}
      sideCard={sideCard}
      basePath={basePath}
      embedded={embedded}
    />
  )
}

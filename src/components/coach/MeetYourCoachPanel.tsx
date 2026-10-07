import { CoachDirectory } from '@/components/coach/CoachDirectory'
import { getCoaches, specialtiesFrom } from '@/lib/coach-directory'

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

import { AccessLogin } from '@/components/access/AccessLogin'

export const metadata = { robots: { index: false, follow: false } }

export default function MilestonesLoginPage() {
  return (
    <AccessLogin
      scope="MILESTONES"
      title="ChatRestore Milestones"
      blurb="The delivery record is shared privately with investors. Enter the password you were given."
      next="/milestones"
    />
  )
}

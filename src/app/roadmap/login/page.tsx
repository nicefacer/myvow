import { AccessLogin } from '@/components/access/AccessLogin'

export const metadata = { robots: { index: false, follow: false } }

export default function RoadmapLoginPage() {
  return (
    <AccessLogin
      scope="ROADMAP"
      title="MyVow Roadmap"
      blurb="This page is shared privately. Enter the password you were given."
      next="/roadmap"
    />
  )
}

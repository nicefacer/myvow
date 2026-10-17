import { notFound, redirect } from 'next/navigation'
import { requireOversightUser } from '@/lib/groups/oversight'
import { oversightPathFor } from '@/lib/groups/oversight-routes'

export const dynamic = 'force-dynamic'

/**
 * Legacy address. Group Oversight now renders inside each role's own dashboard
 * (Slice 25a); this only forwards bookmarks and old notification links there.
 */
export default async function GroupOversightRedirect() {
  const user = await requireOversightUser()
  const target = oversightPathFor(user?.role)
  if (!target) notFound()
  redirect(target)
}

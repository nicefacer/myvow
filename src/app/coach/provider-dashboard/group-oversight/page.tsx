import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireOversightUser } from '@/lib/groups/oversight'
import { GroupOversightPanel } from '@/components/oversight/GroupOversightPanel'

export const metadata: Metadata = { title: 'Group Oversight | MyVow Coach' }
export const dynamic = 'force-dynamic'

/**
 * Group oversight, inside the coach portal.
 *
 * Fail-closed, same as the page this replaces: anything but an oversight role
 * is a 404, never a 403 -- a 403 confirms the page exists.
 */
export default async function CoachGroupOversightPage() {
  const user = await requireOversightUser()
  if (!user) notFound()
  return <GroupOversightPanel />
}

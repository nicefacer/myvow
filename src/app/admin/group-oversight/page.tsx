import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireOversightUser } from '@/lib/groups/oversight'
import { GroupOversightPanel } from '@/components/oversight/GroupOversightPanel'

export const metadata: Metadata = { title: 'Group Oversight | MyVow Admin' }
export const dynamic = 'force-dynamic'

/**
 * Group oversight, inside the admin panel.
 *
 * ADMIN and SUPER_ADMIN were already eligible for this table and the admin
 * sidebar never offered it, so admins had to know the URL. Theirs is the only
 * version that links on to Community Moderation, because acting on a flag is
 * an admin's job and nobody else can do it.
 */
export default async function AdminGroupOversightPage() {
  const user = await requireOversightUser()
  if (!user) notFound()
  return <GroupOversightPanel moderationHref="/admin/community-moderation" />
}

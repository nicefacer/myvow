import { prisma } from '@/lib/prisma'
import { isValidGroupState, ONLINE_STATE } from '@/lib/groups/us-states'

/**
 * Slice 15a: the public group directory query, shared by
 * GET /api/groups/directory and the /groups/directory server page.
 *
 * Discovery fields ONLY. This is served with no auth, so it must never select
 * posts, memberships (beyond a count), invite codes, creator identity, or any
 * other member-only content.
 */
export const DIRECTORY_MAX_RESULTS = 200

export interface DirectoryGroup {
  id: string
  name: string
  description: string | null
  memberCount: number
  contactInfo: string | null
  meetingSchedule: string | null
  mode: 'ONLINE' | 'OFFLINE' | 'BOTH' | null
  programActivities: string[]
  state: string | null
  zip: string | null
}

/** Normalizes a raw ?state= value: uppercase, or null when absent/invalid. */
export function parseDirectoryState(raw: string | null | undefined): string | null {
  if (!raw) return null
  const s = raw.trim().toUpperCase()
  return isValidGroupState(s) ? s : null
}

export async function listDirectoryGroups(state?: string | null): Promise<DirectoryGroup[]> {
  const rows = await prisma.group.findMany({
    where: { isListed: true, state: state ? state : { not: null } },
    orderBy: [{ boostedUntil: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
    take: DIRECTORY_MAX_RESULTS,
    select: {
      id: true,
      name: true,
      description: true,
      contactInfo: true,
      meetingSchedule: true,
      mode: true,
      programActivities: true,
      state: true,
      zip: true,
      _count: { select: { memberships: true } },
    },
  })
  // An online group has no venue, so its ZIP (the leader's own) is never a
  // discovery field: null it out so the public API cannot leak it.
  return rows.map(({ _count, ...g }) => ({
    ...g,
    zip: g.state === ONLINE_STATE ? null : g.zip,
    memberCount: _count.memberships,
  }))
}

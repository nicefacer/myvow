import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'

/**
 * Slice 15c-2 Task 4: ambassador/coach group oversight.
 *
 * Eligible roles: VOLUNTEER (ambassador), COACH, ADMIN, SUPER_ADMIN. The role
 * is always re-read from the database (never trusted from the session token),
 * and anything else resolves to null so callers fail closed with a 404.
 */
export const OVERSIGHT_ROLES = ['VOLUNTEER', 'COACH', 'ADMIN', 'SUPER_ADMIN'] as const
export const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'] as const

export function isOversightRole(role: string | null | undefined): boolean {
  return !!role && (OVERSIGHT_ROLES as readonly string[]).includes(role)
}

export async function requireOversightUser(): Promise<{ id: string; role: string } | null> {
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) return null
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } })
  if (!user || !isOversightRole(user.role)) return null
  return user
}

// Slice 23: the in-dashboard destinations live in the pure ./oversight-routes
// module, so they can be unit-tested without next-auth or Prisma. Re-exported
// here for callers that already import this file.
export {
  OVERSIGHT_DASHBOARD_HREF,
  oversightHrefFor,
  OVERSIGHT_ROUTE_ROLES,
  type OversightRouteRole,
} from './oversight-routes'

export interface OversightGroup {
  id: string
  name: string
  state: string | null
  mode: 'ONLINE' | 'OFFLINE' | 'BOTH' | null
  status: 'LISTED'
  memberCount: number
  postCount: number
  lastActivityAt: string | null
}

export const OVERSIGHT_MAX_RESULTS = 200

/**
 * Listed groups with COUNTS and activity timestamps only. Deliberately selects
 * no member identity, no post/chat bodies and no invite codes.
 */
export async function listOversightGroups(): Promise<OversightGroup[]> {
  const rows = await prisma.group.findMany({
    where: { isListed: true },
    orderBy: { createdAt: 'desc' },
    take: OVERSIGHT_MAX_RESULTS,
    select: {
      id: true,
      name: true,
      state: true,
      mode: true,
      updatedAt: true,
      _count: { select: { memberships: true, posts: true } },
      posts: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
    },
  })
  return rows.map((g) => ({
    id: g.id,
    name: g.name,
    state: g.state,
    mode: g.mode,
    status: 'LISTED' as const,
    memberCount: g._count.memberships,
    postCount: g._count.posts,
    lastActivityAt: (g.posts[0]?.createdAt ?? g.updatedAt).toISOString(),
  }))
}

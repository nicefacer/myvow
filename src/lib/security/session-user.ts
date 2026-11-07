/**
 * Who the caller is, and what role they hold, according to the database.
 *
 * The NextAuth JWT carries a `role`, but it is written once at sign-in and
 * never refreshed (src/lib/auth.ts), and a session lives for up to twelve
 * hours. The browser cannot forge it -- the token is signed -- but a route
 * that trusts it keeps honouring an admin who was demoted, suspended or
 * deleted this morning until their cookie expires. That is the one way a
 * role "from the browser" can still be wrong, and this closes it: identity
 * comes from the session, privilege comes from the row.
 *
 * Returns null when there is no session, the row is gone, or the account is
 * deactivated, suspended, banned or deleted -- the caller answers 401.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import type { Session } from 'next-auth'
import type { Role } from '@prisma/client'
import { prisma } from '@/lib/prisma'

export interface SessionUser {
  id: string
  role: Role
  email: string
}

export const ADMIN_ROLES: readonly Role[] = ['ADMIN', 'SUPER_ADMIN']

export function isAdminRole(role: Role | null | undefined): boolean {
  return !!role && ADMIN_ROLES.includes(role)
}

export async function userFromSession(session: Session | null): Promise<SessionUser | null> {
  const claims = session?.user as { id?: unknown; email?: unknown } | undefined
  const id = typeof claims?.id === 'string' && claims.id ? claims.id : null
  const email = typeof claims?.email === 'string' && claims.email ? claims.email : null
  if (!id && !email) return null

  const row = await prisma.user.findUnique({
    where: id ? { id } : { email: email! },
    select: { id: true, role: true, email: true, isActive: true, status: true, deletedAt: true },
  })
  if (!row || !row.isActive || row.deletedAt || row.status !== 'ACTIVE') return null
  return { id: row.id, role: row.role, email: row.email }
}
